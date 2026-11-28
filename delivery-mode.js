export const isDirectOrder = order => order?.delivery_mode === 'same_day';
export const warehouseOrdersQuery = Object.freeze({
  select:'*', status:'in.(pending,confirmed)', or:'(delivery_mode.is.null,delivery_mode.eq.warehouse)', order:'id.desc',limit:'150'
});
export const warehouseReadyOrders = orders => (orders??[]).filter(order=>
  ['pending','confirmed'].includes(order.status)&&!isDirectOrder(order)
);
export const deliveryModeLabel = (mode,t) => mode === 'same_day'
  ? t('Entrega hoy','Deliver today')
  : mode === 'warehouse' ? t('Enviar a bodega','Send to warehouse') : '';
