const { MENU_BUTTONS } = require('./menu');
const { handleBroadcastText } = require('./admin');
const { handleBrokerText } = require('./broker');
const { handleDriverText } = require('./driver');

function registerText(bot) {
  bot.on('text', async (ctx, next) => {
    const text = ctx.message.text?.trim() || '';
    if (!text || text.startsWith('/')) return next();
    if (MENU_BUTTONS.has(text)) return next();
    if (await handleBroadcastText(ctx)) return;
    if (await handleBrokerText(ctx)) return;
    if (await handleDriverText(ctx)) return;
    return next();
  });
}

module.exports = { registerText };
