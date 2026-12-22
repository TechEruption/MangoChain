const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const Role = { None: 0, Manufacturer: 1, Importer: 2, Inspector: 3, Shipper: 4, Bank: 5 };
const Status = { Created: 0, ProductionLogged: 1, QualityPassed: 2, QualityFailed: 3, InTransit: 4, Completed: 5, Disputed: 6, Cancelled: 7, Delivered: 8 };
const DataType = { Order: 0, Production: 1, Quality: 2, Shipment: 3, Payment: 4, Alert: 5 };

const E = ethers.parseEther("10");
const HASH = ethers.keccak256(ethers.toUtf8Bytes("offchain-record"));

async function deployFixture() {
  const [admin, manufacturer, importer, inspector, shipper, bank, stranger] = await ethers.getSigners();
  const chain = await (await ethers.getContractFactory("MangoSupplyChain")).deploy();
  await chain.registerParticipant(manufacturer.address, Role.Manufacturer, "Mango Pulp Co");
  await chain.registerParticipant(importer.address, Role.Importer, "EuroFresh");
  await chain.registerParticipant(inspector.address, Role.Inspector, "QualityCheck");
  await chain.registerParticipant(shipper.address, Role.Shipper, "ColdSea");
  await chain.registerParticipant(bank.address, Role.Bank, "TradeBank");

  const now = await time.latest();
  const terms = {
    manufacturer: manufacturer.address,
    shipper: shipper.address,
    quantityKg: 5000,
    qMin: 140, qMax: 180,   // 14.0 - 18.0 Brix
    tMin: 20, tMax: 80,     // 2.0 - 8.0 C
    hMin: 600, hMax: 850,   // 60 - 85 %
    dueDate: now + 30 * 24 * 3600,
    shipperShareBps: 1500,  // 15%
    penaltyPerMinute: ethers.parseEther("0.01"),
  };
  return { chain, admin, manufacturer, importer, inspector, shipper, bank, stranger, terms };
}

async function toQualityPassed(f) {
  const { chain, importer, manufacturer, inspector, terms } = f;
  await chain.connect(importer).createOrder(terms, { value: E });
  await chain.connect(manufacturer).logProduction(1, "BATCH-1", HASH);
  await chain.connect(inspector).logQuality(1, 160, HASH);
}

async function toInTransit(f) {
  await toQualityPassed(f);
  await f.chain.connect(f.shipper).startShipment(1);
}

describe("MangoSupplyChain", () => {
  describe("scenario 1: happy path", () => {
    it("locks escrow, runs every step and releases E x Qcheck x Dconfirm", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, manufacturer, shipper, terms } = f;

      await expect(chain.connect(importer).createOrder(terms, { value: E }))
        .to.emit(chain, "OrderCreated");
      expect(await ethers.provider.getBalance(await chain.getAddress())).to.equal(E);

      await chain.connect(manufacturer).logProduction(1, "BATCH-1", HASH);
      await chain.connect(f.inspector).logQuality(1, 160, HASH);
      await chain.connect(shipper).startShipment(1);
      await chain.connect(shipper).recordReading(1, 45, 700, "Mumbai port", 120);
      await expect(chain.connect(importer).confirmDelivery(1)).to.be.revertedWithCustomError(chain, "InvalidState"); // not delivered yet
      await expect(chain.connect(shipper).markDelivered(1)).to.emit(chain, "ShipmentDelivered");
      expect((await chain.connect(importer).getOrder(1)).status).to.equal(Status.Delivered);

      const mBefore = await ethers.provider.getBalance(manufacturer.address);
      const sBefore = await ethers.provider.getBalance(shipper.address);
      await expect(chain.connect(importer).confirmDelivery(1))
        .to.emit(chain, "PaymentReleased").withArgs(1, ethers.parseEther("8.5"), ethers.parseEther("1.5"), 0);

      expect(await ethers.provider.getBalance(manufacturer.address) - mBefore).to.equal(ethers.parseEther("8.5"));
      expect(await ethers.provider.getBalance(shipper.address) - sBefore).to.equal(ethers.parseEther("1.5"));
      expect(await ethers.provider.getBalance(await chain.getAddress())).to.equal(0);
      expect((await chain.connect(importer).getOrder(1)).status).to.equal(Status.Completed);
    });
  });

  describe("scenario 2: quality fails", () => {
    it("flags the shipment, raises an alert and blocks shipping and payment", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, manufacturer, inspector, shipper, terms } = f;
      await chain.connect(importer).createOrder(terms, { value: E });
      await chain.connect(manufacturer).logProduction(1, "BATCH-1", HASH);
      await expect(chain.connect(inspector).logQuality(1, 100, HASH)).to.emit(chain, "AlertRaised");

      const order = await chain.connect(importer).getOrder(1);
      expect(order.status).to.equal(Status.QualityFailed);
      expect(order.qCheck).to.equal(false);
      await expect(chain.connect(shipper).startShipment(1)).to.be.revertedWithCustomError(chain, "InvalidState");
      expect(await chain.computeRelease(1)).to.equal(0);
    });

    it("lets the manufacturer re-log production (corrective action) and pass the second check", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, manufacturer, inspector, terms } = f;
      await chain.connect(importer).createOrder(terms, { value: E });
      await chain.connect(manufacturer).logProduction(1, "BATCH-1", HASH);
      await chain.connect(inspector).logQuality(1, 100, HASH);
      await chain.connect(manufacturer).logProduction(1, "BATCH-1B", HASH);
      expect((await chain.connect(manufacturer).getProduction(1)).version).to.equal(2);
      await chain.connect(inspector).logQuality(1, 165, HASH);
      expect((await chain.connect(importer).getOrder(1)).status).to.equal(Status.QualityPassed);
    });

    it("lets the importer cancel and get a full refund after a failed check", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, manufacturer, inspector, terms } = f;
      await chain.connect(importer).createOrder(terms, { value: E });
      await chain.connect(manufacturer).logProduction(1, "BATCH-1", HASH);
      await chain.connect(inspector).logQuality(1, 100, HASH);
      await expect(chain.connect(importer).cancelOrder(1)).to.changeEtherBalance(importer, E);
      expect((await chain.connect(importer).getOrder(1)).status).to.equal(Status.Cancelled);
    });
  });

  describe("scenario 3: temperature leaves the allowed range", () => {
    it("accumulates Ptotal, raises alerts and deducts the penalty from the shipper", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      const { chain, importer, shipper, manufacturer } = f;

      await chain.connect(shipper).recordReading(1, 45, 700, "Day 1", 60);                 // fine
      await expect(chain.connect(shipper).recordReading(1, 120, 700, "Day 2", 90))         // 12.0 C: too warm
        .to.emit(chain, "AlertRaised");
      await chain.connect(shipper).recordReading(1, 45, 900, "Day 3", 30);                 // 90 % humidity: too wet

      let order = await chain.connect(importer).getOrder(1);
      expect(order.outOfRangeMinutes).to.equal(120); // Ptotal = 90 + 30
      expect(await chain.currentPenalty(1)).to.equal(ethers.parseEther("1.2")); // 120 min x 0.01

      await chain.connect(shipper).markDelivered(1);
      await expect(chain.connect(importer).confirmDelivery(1)).to.changeEtherBalances(
        [manufacturer, shipper, importer],
        [ethers.parseEther("8.5"), ethers.parseEther("0.3"), ethers.parseEther("1.2")]
      );
      const pay = await chain.connect(importer).getPayment(1);
      expect(pay.penalty).to.equal(ethers.parseEther("1.2"));
    });

    it("never takes more than the shipper's share", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await f.chain.connect(f.shipper).recordReading(1, 300, 700, "Heatwave", 100000);
      expect(await f.chain.currentPenalty(1)).to.equal(ethers.parseEther("1.5"));
    });
  });

  describe("delivered step", () => {
    it("only the shipper of the order can mark delivered, and readings stop afterwards", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await expect(f.chain.connect(f.importer).markDelivered(1)).to.be.revertedWithCustomError(f.chain, "WrongRole");
      await f.chain.connect(f.shipper).markDelivered(1);
      await expect(f.chain.connect(f.shipper).recordReading(1, 45, 700, "x", 5)).to.be.revertedWithCustomError(f.chain, "InvalidState");
      await expect(f.chain.connect(f.shipper).markDelivered(1)).to.be.revertedWithCustomError(f.chain, "InvalidState");
    });

    it("the importer can dispute after the shipper marked delivered", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await f.chain.connect(f.shipper).markDelivered(1);
      await f.chain.connect(f.importer).raiseDispute(1, "Goods damaged");
      expect((await f.chain.connect(f.importer).getOrder(1)).status).to.equal(Status.Disputed);
    });
  });

  describe("scenario 4: importer never confirms delivery", () => {
    it("keeps the money in escrow", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      expect(await ethers.provider.getBalance(await f.chain.getAddress())).to.equal(E);
      expect(await f.chain.computeRelease(1)).to.equal(0); // Dconfirm = 0
    });

    it("only the importer of that order may confirm", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await expect(f.chain.connect(f.shipper).confirmDelivery(1)).to.be.revertedWithCustomError(f.chain, "WrongRole");
    });
  });

  describe("scenario 5: RBAC", () => {
    it("rejects actions by the wrong role", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, manufacturer, inspector, shipper, bank, terms } = f;
      await expect(chain.connect(manufacturer).createOrder(terms, { value: E })).to.be.revertedWithCustomError(chain, "WrongRole");
      await chain.connect(importer).createOrder(terms, { value: E });
      await expect(chain.connect(bank).logProduction(1, "X", HASH)).to.be.revertedWithCustomError(chain, "WrongRole");
      await expect(chain.connect(shipper).logQuality(1, 160, HASH)).to.be.revertedWithCustomError(chain, "WrongRole");
      await chain.connect(manufacturer).logProduction(1, "B", HASH);
      await expect(chain.connect(manufacturer).logQuality(1, 160, HASH)).to.be.revertedWithCustomError(chain, "WrongRole");
      await chain.connect(inspector).logQuality(1, 160, HASH);
      await expect(chain.connect(importer).startShipment(1)).to.be.revertedWithCustomError(chain, "WrongRole");
    });

    it("hides data types according to the matrix (bank: no quality; inspector: no payment)", async () => {
      const f = await loadFixture(deployFixture);
      await toQualityPassed(f);
      const { chain, bank, inspector, shipper, importer } = f;
      await expect(chain.connect(bank).getQuality(1)).to.be.revertedWithCustomError(chain, "AccessDenied");
      await expect(chain.connect(bank).getProduction(1)).to.be.revertedWithCustomError(chain, "AccessDenied");
      await expect(chain.connect(inspector).getPayment(1)).to.be.revertedWithCustomError(chain, "AccessDenied");
      await expect(chain.connect(shipper).getPayment(1)).to.be.revertedWithCustomError(chain, "AccessDenied");
      await expect(chain.connect(shipper).getQuality(1)).to.be.revertedWithCustomError(chain, "AccessDenied");
      expect((await chain.connect(bank).getPayment(1)).escrow).to.equal(E);
      expect((await chain.connect(importer).getQuality(1)).passed).to.equal(true);
    });

    it("exposes A(u, d) as a function", async () => {
      const f = await loadFixture(deployFixture);
      expect(await f.chain.canAccess(f.bank.address, DataType.Payment)).to.equal(true);
      expect(await f.chain.canAccess(f.bank.address, DataType.Quality)).to.equal(false);
      expect(await f.chain.canAccess(f.stranger.address, DataType.Order)).to.equal(false);
    });

    it("blocks unregistered accounts and other parties' orders", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, stranger, importer, terms, admin } = f;
      await expect(chain.connect(stranger).createOrder(terms, { value: E })).to.be.revertedWithCustomError(chain, "WrongRole");
      await chain.connect(importer).createOrder(terms, { value: E });
      await expect(chain.connect(stranger).getOrder(1)).to.be.revertedWithCustomError(chain, "AccessDenied");

      // a second importer cannot see the first importer's order
      await chain.connect(admin).registerParticipant(stranger.address, Role.Importer, "Other importer");
      await expect(chain.connect(stranger).getOrder(1)).to.be.revertedWithCustomError(chain, "NotPartyToOrder");
    });

    it("only the owner can register participants", async () => {
      const f = await loadFixture(deployFixture);
      await expect(f.chain.connect(f.importer).registerParticipant(f.stranger.address, Role.Bank, "x"))
        .to.be.revertedWithCustomError(f.chain, "NotOwner");
    });
  });

  describe("scenario 6: records cannot be changed after the fact", () => {
    it("rejects inspecting twice, re-logging after a pass, and editing readings", async () => {
      const f = await loadFixture(deployFixture);
      await toQualityPassed(f);
      const { chain, inspector, manufacturer } = f;
      await expect(chain.connect(inspector).logQuality(1, 100, HASH)).to.be.revertedWithCustomError(chain, "InvalidState");
      await expect(chain.connect(manufacturer).logProduction(1, "NEW", HASH)).to.be.revertedWithCustomError(chain, "InvalidState");
      // there is no function that edits or deletes a reading: the array only grows
      await f.chain.connect(f.shipper).startShipment(1);
      await f.chain.connect(f.shipper).recordReading(1, 45, 700, "a", 10);
      await f.chain.connect(f.shipper).recordReading(1, 45, 700, "b", 10);
      expect((await f.chain.connect(f.shipper).getReadings(1)).length).to.equal(2);
    });
  });

  describe("scenario 7: disputes", () => {
    it("freezes the order and the bank can refund the importer", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      const { chain, importer, bank, shipper } = f;
      await expect(chain.connect(importer).raiseDispute(1, "Goods arrived warm")).to.emit(chain, "DisputeRaised");
      await expect(chain.connect(importer).confirmDelivery(1)).to.be.revertedWithCustomError(chain, "InvalidState");
      await expect(chain.connect(shipper).recordReading(1, 45, 700, "x", 5)).to.be.revertedWithCustomError(chain, "InvalidState");
      await expect(chain.connect(bank).resolveDispute(1, true)).to.changeEtherBalance(importer, E);
      expect((await chain.connect(importer).getOrder(1)).status).to.equal(Status.Cancelled);
    });

    it("the bank can also decide to pay out the normal split", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      const { chain, shipper, bank, manufacturer } = f;
      await chain.connect(shipper).raiseDispute(1, "Importer refuses to confirm");
      await expect(chain.connect(bank).resolveDispute(1, false)).to.changeEtherBalances(
        [manufacturer, shipper], [ethers.parseEther("8.5"), ethers.parseEther("1.5")]
      );
    });

    it("outsiders cannot raise disputes and only the bank resolves", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await expect(f.chain.connect(f.inspector).raiseDispute(1, "x")).to.be.revertedWithCustomError(f.chain, "NotPartyToOrder");
      await f.chain.connect(f.importer).raiseDispute(1, "x");
      await expect(f.chain.connect(f.importer).resolveDispute(1, true)).to.be.revertedWithCustomError(f.chain, "WrongRole");
    });
  });

  describe("input validation", () => {
    it("rejects bad orders", async () => {
      const f = await loadFixture(deployFixture);
      const { chain, importer, terms, stranger } = f;
      await expect(chain.connect(importer).createOrder(terms)).to.be.revertedWithCustomError(chain, "InvalidInput");
      await expect(chain.connect(importer).createOrder({ ...terms, tMin: 90, tMax: 10 }, { value: E })).to.be.revertedWithCustomError(chain, "InvalidInput");
      await expect(chain.connect(importer).createOrder({ ...terms, shipper: stranger.address }, { value: E })).to.be.revertedWithCustomError(chain, "InvalidInput");
      await expect(chain.connect(importer).createOrder({ ...terms, dueDate: 1 }, { value: E })).to.be.revertedWithCustomError(chain, "InvalidInput");
    });

    it("flags late delivery", async () => {
      const f = await loadFixture(deployFixture);
      await toInTransit(f);
      await time.increase(31 * 24 * 3600);
      await f.chain.connect(f.shipper).markDelivered(1);
      await f.chain.connect(f.importer).confirmDelivery(1);
      expect((await f.chain.connect(f.importer).getOrder(1)).deliveredLate).to.equal(true);
    });
  });
});
