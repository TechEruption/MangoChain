// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./RoleRegistry.sol";

/**
 * Mango pulp supply chain (thesis chapter 3).
 *
 * Logical contracts from section 3.2.2, kept in one deployable unit so they share state:
 *   1. Purchase Contract            -> createOrder, cancelOrder           (escrow lock)
 *   2. Production log               -> logProduction                      (activates shipping)
 *   3. Quality Verification         -> logQuality
 *   4. Shipping Contract            -> startShipment, recordReading       (sensor values entered by the shipper)
 *   5. Payment Release Contract     -> confirmDelivery, resolveDispute    (P_release = E x Qcheck x Dconfirm)
 *
 * Money is the local chain's native test currency (ETH), held in this contract as escrow.
 * Sensor / quality values are fixed-point with ONE decimal: 4.5 C is passed as 45.
 */
contract MangoSupplyChain is RoleRegistry {
    enum Status {
        Created,          // escrow locked, waiting for production
        ProductionLogged, // shipping contract activated, waiting for inspection
        QualityPassed,    // Qcheck = 1, ready to ship
        QualityFailed,    // corrective action needed
        InTransit,        // sensor readings being recorded
        Completed,        // delivery confirmed and escrow released
        Disputed,         // frozen until the bank resolves it
        Cancelled,        // escrow refunded to the importer
        Delivered         // shipper marked the goods delivered, waiting for the importer to confirm
    }

    enum AlertKind { QualityFailed, TemperatureOutOfRange, HumidityOutOfRange, PenaltyApplied, LateDelivery, Dispute }

    struct Terms {
        address manufacturer;
        address shipper;
        uint256 quantityKg;
        int256 qMin;               // acceptable quality range (e.g. Brix x10)
        int256 qMax;
        int256 tMin;               // acceptable temperature range (C x10)
        int256 tMax;
        int256 hMin;               // acceptable humidity range (% x10)
        int256 hMax;
        uint256 dueDate;           // Ddue (unix seconds)
        uint16 shipperShareBps;    // share of E that goes to the shipper (basis points)
        uint256 penaltyPerMinute;  // wei deducted per minute spent out of range
    }

    struct Order {
        uint256 id;
        Terms terms;
        address importer;
        uint256 escrow;            // E
        Status status;
        bool qCheck;               // Qcheck
        bool dConfirm;             // Dconfirm
        uint256 createdAt;
        uint256 outOfRangeMinutes; // Ptotal
        bool deliveredLate;
    }

    struct Production {
        string batchId;
        bytes32 dataHash;          // hash of off-chain production record
        uint256 loggedAt;
        uint256 version;           // grows with every corrective re-submission
    }

    struct Quality {
        int256 measured;           // S
        bytes32 reportHash;        // hash of off-chain inspection report
        bool passed;
        address inspector;
        uint256 checkedAt;
    }

    struct Reading {
        int256 temperature;
        int256 humidity;
        string location;
        uint256 durationMinutes;   // how long this condition lasted (user-entered)
        uint256 recordedAt;
        bool violation;            // P(t) = 1
    }

    struct Alert {
        AlertKind kind;
        string message;
        uint256 createdAt;
    }

    struct Payment {
        uint256 escrow;
        uint256 penalty;
        uint256 paidManufacturer;
        uint256 paidShipper;
        uint256 refundedImporter;
        bool released;
    }

    uint256 public orderCount;
    mapping(uint256 => Order) private _orders;
    mapping(uint256 => Production) private _production;
    mapping(uint256 => Quality) private _quality;
    mapping(uint256 => Reading[]) private _readings;
    mapping(uint256 => Alert[]) private _alerts;
    mapping(uint256 => Payment) private _payments;
    mapping(uint256 => string) private _disputeReason;

    bool private _locked;

    event OrderCreated(uint256 indexed id, address indexed importer, address manufacturer, address shipper, uint256 escrow);
    event ProductionLogged(uint256 indexed id, string batchId, bytes32 dataHash, uint256 version);
    event QualityLogged(uint256 indexed id, int256 measured, bool passed);
    event ShipmentStarted(uint256 indexed id, address shipper);
    event ReadingRecorded(uint256 indexed id, int256 temperature, int256 humidity, bool violation, uint256 outOfRangeMinutes);
    event AlertRaised(uint256 indexed id, AlertKind kind, string message);
    event ShipmentDelivered(uint256 indexed id, bool late);
    event DeliveryConfirmed(uint256 indexed id, bool late);
    event PaymentReleased(uint256 indexed id, uint256 toManufacturer, uint256 toShipper, uint256 refundedToImporter);
    event DisputeRaised(uint256 indexed id, address by, string reason);
    event DisputeResolved(uint256 indexed id, bool refundedImporter);
    event OrderCancelled(uint256 indexed id, uint256 refunded);

    error NoSuchOrder();
    error InvalidState(Status actual);
    error NotPartyToOrder();
    error InvalidInput(string reason);
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (_locked) revert Reentrancy();
        _locked = true;
        _;
        _locked = false;
    }

    modifier exists(uint256 id) {
        if (id == 0 || id > orderCount) revert NoSuchOrder();
        _;
    }

    modifier inState(uint256 id, Status s) {
        Status actual = _orders[id].status;
        if (actual != s) revert InvalidState(actual);
        _;
    }

    // ---------------------------------------------------------------------------------
    // 1. Purchase contract
    // ---------------------------------------------------------------------------------

    /// Importer places an order; msg.value is E and is held in escrow by this contract.
    function createOrder(Terms calldata t) external payable onlyRole(Role.Importer) returns (uint256 id) {
        if (msg.value == 0) revert InvalidInput("escrow payment required");
        if (roleOf[t.manufacturer] != Role.Manufacturer) revert InvalidInput("manufacturer not registered");
        if (roleOf[t.shipper] != Role.Shipper) revert InvalidInput("shipper not registered");
        if (t.quantityKg == 0) revert InvalidInput("quantity required");
        if (t.qMin > t.qMax || t.tMin > t.tMax || t.hMin > t.hMax) revert InvalidInput("min greater than max");
        if (t.dueDate <= block.timestamp) revert InvalidInput("due date in the past");
        if (t.shipperShareBps > 5000) revert InvalidInput("shipper share above 50%");

        id = ++orderCount;
        Order storage o = _orders[id];
        o.id = id;
        o.terms = t;
        o.importer = msg.sender;
        o.escrow = msg.value;
        o.status = Status.Created;
        o.createdAt = block.timestamp;

        emit OrderCreated(id, msg.sender, t.manufacturer, t.shipper, msg.value);
    }

    /// Importer takes the money back if production never started or quality failed.
    function cancelOrder(uint256 id) external exists(id) nonReentrant {
        Order storage o = _orders[id];
        if (msg.sender != o.importer) revert NotPartyToOrder();
        if (o.status != Status.Created && o.status != Status.QualityFailed) revert InvalidState(o.status);

        uint256 amount = o.escrow;
        o.escrow = 0;
        o.status = Status.Cancelled;
        _payments[id].refundedImporter = amount;
        _payments[id].released = true;
        _send(o.importer, amount);
        emit OrderCancelled(id, amount);
    }

    // ---------------------------------------------------------------------------------
    // 2. Production logging
    // ---------------------------------------------------------------------------------

    /// Manufacturer logs production (or re-logs it after a failed inspection = corrective action).
    function logProduction(uint256 id, string calldata batchId, bytes32 dataHash)
        external
        onlyRole(Role.Manufacturer)
        exists(id)
    {
        Order storage o = _orders[id];
        if (o.terms.manufacturer != msg.sender) revert NotPartyToOrder();
        if (o.status != Status.Created && o.status != Status.QualityFailed) revert InvalidState(o.status);
        if (bytes(batchId).length == 0) revert InvalidInput("batch id required");

        Production storage p = _production[id];
        p.batchId = batchId;
        p.dataHash = dataHash;
        p.loggedAt = block.timestamp;
        p.version += 1;

        o.status = Status.ProductionLogged; // shipping contract is now active
        o.qCheck = false;
        emit ProductionLogged(id, batchId, dataHash, p.version);
    }

    // ---------------------------------------------------------------------------------
    // 3. Quality verification
    // ---------------------------------------------------------------------------------

    /// Inspector records the measured value S. Passes only if Smin <= S <= Smax.
    function logQuality(uint256 id, int256 measured, bytes32 reportHash)
        external
        onlyRole(Role.Inspector)
        exists(id)
        inState(id, Status.ProductionLogged)
    {
        Order storage o = _orders[id];
        bool passed = measured >= o.terms.qMin && measured <= o.terms.qMax;

        _quality[id] = Quality(measured, reportHash, passed, msg.sender, block.timestamp);
        o.qCheck = passed;
        o.status = passed ? Status.QualityPassed : Status.QualityFailed;

        emit QualityLogged(id, measured, passed);
        if (!passed) {
            _alert(id, AlertKind.QualityFailed, "Quality outside the agreed range: shipment flagged, corrective action required");
        }
    }

    // ---------------------------------------------------------------------------------
    // 4. Shipping contract (sensor values are typed in by the shipper)
    // ---------------------------------------------------------------------------------

    function startShipment(uint256 id) external onlyRole(Role.Shipper) exists(id) inState(id, Status.QualityPassed) {
        Order storage o = _orders[id];
        if (o.terms.shipper != msg.sender) revert NotPartyToOrder();
        o.status = Status.InTransit;
        emit ShipmentStarted(id, msg.sender);
    }

    /**
     * Records one reading. P(t) = 1 when S(t) < Smin or S(t) > Smax; the minutes the condition lasted
     * are added to Ptotal (a discrete version of the integral of P(t) dt).
     */
    function recordReading(
        uint256 id,
        int256 temperature,
        int256 humidity,
        string calldata location,
        uint256 durationMinutes
    ) external onlyRole(Role.Shipper) exists(id) inState(id, Status.InTransit) {
        Order storage o = _orders[id];
        if (o.terms.shipper != msg.sender) revert NotPartyToOrder();
        if (durationMinutes == 0) revert InvalidInput("duration required");

        bool tempBad = temperature < o.terms.tMin || temperature > o.terms.tMax;
        bool humBad = humidity < o.terms.hMin || humidity > o.terms.hMax;
        bool violation = tempBad || humBad;

        _readings[id].push(Reading(temperature, humidity, location, durationMinutes, block.timestamp, violation));
        if (violation) o.outOfRangeMinutes += durationMinutes;

        emit ReadingRecorded(id, temperature, humidity, violation, o.outOfRangeMinutes);

        if (tempBad) _alert(id, AlertKind.TemperatureOutOfRange, "Temperature outside the allowed range");
        if (humBad) _alert(id, AlertKind.HumidityOutOfRange, "Humidity outside the allowed range");
        if (violation) {
            _alert(id, AlertKind.PenaltyApplied, "Penalty accrued against the shipping company");
        }
    }

    // ---------------------------------------------------------------------------------
    // 5. Delivery confirmation + payment release
    // ---------------------------------------------------------------------------------

    /// Shipper says the goods have arrived. This stops the sensor readings and asks the importer to confirm.
    function markDelivered(uint256 id) external onlyRole(Role.Shipper) exists(id) inState(id, Status.InTransit) {
        Order storage o = _orders[id];
        if (o.terms.shipper != msg.sender) revert NotPartyToOrder();
        o.status = Status.Delivered;
        o.deliveredLate = block.timestamp > o.terms.dueDate;
        emit ShipmentDelivered(id, o.deliveredLate);
        if (o.deliveredLate) _alert(id, AlertKind.LateDelivery, "Delivered after the agreed due date");
    }

    /// Importer confirms receipt (Dconfirm = 1). Payment is released automatically.
    function confirmDelivery(uint256 id) external onlyRole(Role.Importer) exists(id) inState(id, Status.Delivered) nonReentrant {
        Order storage o = _orders[id];
        if (o.importer != msg.sender) revert NotPartyToOrder();

        o.dConfirm = true;
        emit DeliveryConfirmed(id, o.deliveredLate);

        _release(id);
    }

    /// P_release = E x (Qcheck x Dconfirm)
    function computeRelease(uint256 id) public view exists(id) returns (uint256) {
        Order storage o = _orders[id];
        return o.escrow * ((o.qCheck ? 1 : 0) * (o.dConfirm ? 1 : 0));
    }

    /// Penalty in wei = Ptotal x rate, never more than the shipper's share.
    function currentPenalty(uint256 id) public view exists(id) returns (uint256) {
        Order storage o = _orders[id];
        uint256 shipperShare = (o.escrow * o.terms.shipperShareBps) / 10_000;
        uint256 p = o.outOfRangeMinutes * o.terms.penaltyPerMinute;
        return p > shipperShare ? shipperShare : p;
    }

    function _release(uint256 id) private {
        uint256 amount = computeRelease(id);
        if (amount == 0) return; // Qcheck or Dconfirm missing: money stays in escrow
        _payOut(id, amount);
    }

    /// Splits `amount` between manufacturer and shipper, deducts the penalty from the shipper
    /// and refunds that penalty to the importer.
    function _payOut(uint256 id, uint256 amount) private {
        Order storage o = _orders[id];
        uint256 shipperShare = (amount * o.terms.shipperShareBps) / 10_000;
        uint256 penalty = currentPenalty(id);
        uint256 shipperPay = shipperShare - penalty;
        uint256 manufacturerPay = amount - shipperShare;

        o.escrow = 0;
        o.status = Status.Completed;

        Payment storage p = _payments[id];
        p.escrow = amount;
        p.penalty = penalty;
        p.paidManufacturer = manufacturerPay;
        p.paidShipper = shipperPay;
        p.refundedImporter = penalty;
        p.released = true;

        _send(o.terms.manufacturer, manufacturerPay);
        _send(o.terms.shipper, shipperPay);
        _send(o.importer, penalty);

        emit PaymentReleased(id, manufacturerPay, shipperPay, penalty);
    }

    // ---------------------------------------------------------------------------------
    // Disputes (section 3.4): the bank freezes and resolves
    // ---------------------------------------------------------------------------------

    function raiseDispute(uint256 id, string calldata reason) external exists(id) {
        Order storage o = _orders[id];
        if (msg.sender != o.importer && msg.sender != o.terms.manufacturer && msg.sender != o.terms.shipper) {
            revert NotPartyToOrder();
        }
        if (o.status == Status.Completed || o.status == Status.Cancelled || o.status == Status.Disputed) {
            revert InvalidState(o.status);
        }
        o.status = Status.Disputed;
        _disputeReason[id] = reason;
        emit DisputeRaised(id, msg.sender, reason);
        _alert(id, AlertKind.Dispute, reason);
    }

    /// Bank decides: refund the whole escrow to the importer, or pay out the normal split.
    function resolveDispute(uint256 id, bool refundImporter) external onlyRole(Role.Bank) exists(id) inState(id, Status.Disputed) nonReentrant {
        Order storage o = _orders[id];
        uint256 amount = o.escrow;

        if (refundImporter) {
            o.escrow = 0;
            o.status = Status.Cancelled;
            Payment storage p = _payments[id];
            p.escrow = amount;
            p.refundedImporter = amount;
            p.released = true;
            _send(o.importer, amount);
        } else {
            _payOut(id, amount);
        }
        emit DisputeResolved(id, refundImporter);
    }

    // ---------------------------------------------------------------------------------
    // Read side. Every getter applies the RBAC matrix A(u, d).
    // ---------------------------------------------------------------------------------

    function getOrder(uint256 id) external view exists(id) canRead(DataType.Order) returns (Order memory) {
        _requireVisible(id);
        return _orders[id];
    }

    function getProduction(uint256 id) external view exists(id) canRead(DataType.Production) returns (Production memory) {
        _requireVisible(id);
        return _production[id];
    }

    function getQuality(uint256 id) external view exists(id) canRead(DataType.Quality) returns (Quality memory) {
        _requireVisible(id);
        return _quality[id];
    }

    function getReadings(uint256 id) external view exists(id) canRead(DataType.Shipment) returns (Reading[] memory) {
        _requireVisible(id);
        return _readings[id];
    }

    function getAlerts(uint256 id) external view exists(id) canRead(DataType.Alert) returns (Alert[] memory) {
        _requireVisible(id);
        return _alerts[id];
    }

    function getPayment(uint256 id) external view exists(id) canRead(DataType.Payment) returns (Payment memory) {
        _requireVisible(id);
        Payment memory p = _payments[id];
        if (!p.released) {
            p.escrow = _orders[id].escrow;   // live escrow balance while funds are still locked
            p.penalty = currentPenalty(id);  // penalty accrued so far
        }
        return p;
    }

    function getDisputeReason(uint256 id) external view exists(id) canRead(DataType.Order) returns (string memory) {
        _requireVisible(id);
        return _disputeReason[id];
    }

    /// Importer / manufacturer / shipper only see their own orders; inspector and bank see all.
    function _requireVisible(uint256 id) private view {
        Role r = roleOf[msg.sender];
        if (r == Role.Inspector || r == Role.Bank) return;
        Order storage o = _orders[id];
        if (msg.sender != o.importer && msg.sender != o.terms.manufacturer && msg.sender != o.terms.shipper) {
            revert NotPartyToOrder();
        }
    }

    // ---------------------------------------------------------------------------------

    function _alert(uint256 id, AlertKind kind, string memory message) private {
        _alerts[id].push(Alert(kind, message, block.timestamp));
        emit AlertRaised(id, kind, message);
    }

    function _send(address to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok, ) = payable(to).call{ value: amount }("");
        if (!ok) revert TransferFailed();
    }
}
