function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ketma-ket yuborish. delayMs — Telegram limitidan past (odatda 50ms ≈ 20/s).
 */
async function deliverBroadcast(userIds, send, { delayMs = 50, sleepFn = sleep } = {}) {
  let delivered = 0;
  let failed = 0;
  const ids = Array.isArray(userIds) ? userIds : [];
  for (let i = 0; i < ids.length; i++) {
    try {
      await send(ids[i]);
      delivered += 1;
    } catch {
      failed += 1;
    }
    if (delayMs > 0 && i < ids.length - 1) await sleepFn(delayMs);
  }
  return { delivered, failed, total: ids.length };
}

module.exports = { deliverBroadcast };
