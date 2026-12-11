const { formatOrderMessage, orderActionKeyboard } = require('../lib/notifications');
const { isOrderActive, EXPIRED_USER_MSG } = require('../lib/orders');

async function deliverOrderToDriver(ctx, orderId, { fromGroup = false } = {}) {
  const { active, reason, order } = await isOrderActive(orderId);
  if (!active || !order) {
    await ctx.reply(reason === 'taken' ? 'Bu yuk allaqachon olingan!' : EXPIRED_USER_MSG);
    return false;
  }
  await ctx.reply(formatOrderMessage(order, null), {
    parse_mode: 'HTML',
    ...orderActionKeyboard(order, {
      acceptAction: fromGroup ? 'accept_group_order' : 'accept_order',
    }),
  });
  return true;
}

module.exports = { deliverOrderToDriver };
