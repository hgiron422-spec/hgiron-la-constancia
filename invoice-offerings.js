// Fixed promotional names approved by the business; never inferred from the
// sale, prices, catalog or warehouse availability.
export const invoiceOfferings=Object.freeze([
  'Queso duro','Queso duro blando','Queso con chile','Queso fresco','Queso Oaxaca',
  'Quesillo para pupusas','Requesón','Cuajada','Jugo Del Valle de mandarina',
  'Jugo Del Valle de naranja','Frijoles',
]);
export const offeringsHeading=lang=>lang==='en'?'Products we offer':'Productos que ofrecemos';
export const offeringsText=names=>names.join(' · ');
