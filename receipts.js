// Fotos de comprobantes (Zelle o cheque): se reducen en el teléfono y se suben a un espacio privado.
export async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file; // HEIC u otros: se suben tal cual
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; }
}

export async function uploadReceipt(ctx, paymentId, file) {
  if (!file) return null;
  if (file.size > 6 * 1024 * 1024 * 2) throw new Error('too-big');
  const blob = await shrink(file);
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : /hei[cf]/.test(blob.type) ? 'heic' : 'jpg';
  const path = ctx.user.id + '/pago-' + paymentId + '-' + Date.now() + '.' + ext;
  await ctx.db.storage.upload('comprobantes', path, blob);
  await ctx.db.rpc('lc_attach_payment_receipt', {p_payment_id: Number(paymentId), p_path: path});
  return path;
}

export async function openReceipt(ctx, path) {
  const w = window.open('', '_blank');
  try { const href = await ctx.db.storage.signedUrl('comprobantes', path, 600); if (w) w.location.href = href; else location.href = href; }
  catch (e) { w?.close(); throw e; }
}

export function photoInput(ctx) {
  const {el, t2:t} = ctx;
  const input = el('input', {type:'file', accept:'image/*', capture:'environment'});
  const preview = el('img', {class:'receipt-preview', alt:'', hidden:true});
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    if (f) { preview.src = URL.createObjectURL(f); preview.hidden = false; } else preview.hidden = true;
  });
  const node = el('label', {class:'ops-field receipt-field'}, el('span', {}, '📷 ' + t('Foto del comprobante (recomendado)','Receipt photo (recommended)')), input, preview);
  return {node, input, file: () => input.files?.[0] ?? null, clear: () => { input.value = ''; preview.hidden = true; }};
}
