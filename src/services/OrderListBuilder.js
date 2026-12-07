// <<control>> OrderListBuilder.buildOrders(takeoff) -> one SupplierOrder per supplier (FR-29).

class OrderListBuilder {
  buildOrders(takeoff) {
    const orders = new Map();
    for (const line of takeoff) {
      let supplierOrder = orders.get(line.supplierId);
      if (!supplierOrder) {
        supplierOrder = { supplierId: line.supplierId, supplierName: line.supplierName, lines: [] };
        orders.set(line.supplierId, supplierOrder);
      }
      this.addOrderLine(supplierOrder, line);
    }
    return [...orders.values()];
  }

  addOrderLine(supplierOrder, line) {
    supplierOrder.lines.push({
      materialId: line.materialId,
      materialName: line.materialName,
      unit: line.unit,
      quantity: line.purchaseQty,
    });
  }
}

module.exports = { OrderListBuilder };
