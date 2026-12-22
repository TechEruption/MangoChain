// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * RBAC layer (thesis section 3.2.4).
 *
 * Access function  A(u, d) = 1 if role R_u may access data type d, else 0.
 * The role -> data-type matrix is set once in the constructor.
 */
contract RoleRegistry {
    enum Role { None, Manufacturer, Importer, Inspector, Shipper, Bank }
    enum DataType { Order, Production, Quality, Shipment, Payment, Alert }

    address public owner; // network administrator (plays the "Certification Authority")

    mapping(address => Role) public roleOf;
    mapping(address => string) public nameOf;

    // permission[role][dataType]
    mapping(Role => mapping(DataType => bool)) private _permission;

    event ParticipantRegistered(address indexed account, Role role, string name);
    event ParticipantRevoked(address indexed account);

    error NotOwner();
    error WrongRole(Role required, Role actual);
    error AccessDenied(address user, DataType dataType);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRole(Role required) {
        Role actual = roleOf[msg.sender];
        if (actual != required) revert WrongRole(required, actual);
        _;
    }

    /// Read-side RBAC check: reverts unless A(msg.sender, d) == 1
    modifier canRead(DataType d) {
        if (!canAccess(msg.sender, d)) revert AccessDenied(msg.sender, d);
        _;
    }

    constructor() {
        owner = msg.sender;

        // Order: every participant
        _grant(Role.Manufacturer, DataType.Order);
        _grant(Role.Importer, DataType.Order);
        _grant(Role.Inspector, DataType.Order);
        _grant(Role.Shipper, DataType.Order);
        _grant(Role.Bank, DataType.Order);

        // Production: manufacturer, importer, inspector (shipper + bank excluded)
        _grant(Role.Manufacturer, DataType.Production);
        _grant(Role.Importer, DataType.Production);
        _grant(Role.Inspector, DataType.Production);

        // Quality: manufacturer, importer, inspector (bank + shipper excluded)
        _grant(Role.Manufacturer, DataType.Quality);
        _grant(Role.Importer, DataType.Quality);
        _grant(Role.Inspector, DataType.Quality);

        // Shipment / sensor data: everyone except the bank
        _grant(Role.Manufacturer, DataType.Shipment);
        _grant(Role.Importer, DataType.Shipment);
        _grant(Role.Inspector, DataType.Shipment);
        _grant(Role.Shipper, DataType.Shipment);

        // Payment / escrow: manufacturer, importer, bank (inspector + shipper excluded)
        _grant(Role.Manufacturer, DataType.Payment);
        _grant(Role.Importer, DataType.Payment);
        _grant(Role.Bank, DataType.Payment);

        // Alerts: everyone except the bank
        _grant(Role.Manufacturer, DataType.Alert);
        _grant(Role.Importer, DataType.Alert);
        _grant(Role.Inspector, DataType.Alert);
        _grant(Role.Shipper, DataType.Alert);
    }

    function _grant(Role r, DataType d) private {
        _permission[r][d] = true;
    }

    /// A(u, d)
    function canAccess(address user, DataType d) public view returns (bool) {
        return _permission[roleOf[user]][d];
    }

    function registerParticipant(address account, Role role, string calldata name) external onlyOwner {
        require(role != Role.None, "role required");
        roleOf[account] = role;
        nameOf[account] = name;
        emit ParticipantRegistered(account, role, name);
    }

    function revokeParticipant(address account) external onlyOwner {
        roleOf[account] = Role.None;
        emit ParticipantRevoked(account);
    }
}
