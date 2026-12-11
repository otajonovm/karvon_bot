require('./config/env');

console.log('[bot] Karvon index.js yuklanmoqda...');

if (process.env.PORT && !process.env.KARVON_CHILD) {
  require('./lib/healthServer').startHealthServer();
}

const { Telegraf } = require('telegraf');
const { validateEnv, printEnvHelp } = require('./lib/validateEnv');
const { resolveSupabaseUrl } = require('./lib/supabase');
const { getRoyalCargoGroupId } = require('./config/constants');
const { handleRoyalGroupMessage } = require('./lib/groupSecurity');
const { markLaunched, markOk, markError } = require('./lib/botHealth');
const { startFeedbackLoop } = require('./lib/dealFeedback');
const { startSubscriptionLoops } = require('./lib/subscriptionReminders');
const { ensureLoaded } = require('./lib/wizardState');

const missing = validateEnv();
if (missing.length) {
  for (const key of missing) console.error(`Missing required env variable: ${key}`);
  printEnvHelp(missing);
  process.exit(1);
}

console.log(`[bot] Supabase: ${resolveSupabaseUrl() || "YO'Q"}`);

const bot = new Telegraf(process.env.BOT_TOKEN);
const royalGroupId = getRoyalCargoGroupId();
if (royalGroupId) {
  console.log(`[bot] Rasmiy guruh nazorati: ${royalGroupId}`);
} else {
  console.warn("[bot] ROYAL_CARGO_GROUP_ID yo'q — karvon.env ga qo'shing!");
}

bot.use(async (ctx, next) => {
  if (ctx.from?.id) await ensureLoaded(ctx.from.id);
  return next();
});

bot.on('message', async (ctx, next) => {
  try {
    const handled = await handleRoyalGroupMessage(ctx);
    if (handled) return;
  } catch (err) {
    console.error('[group-security] handler:', err.message);
  }
  return next();
});

require('./handlers/start').registerStart(bot);
require('./handlers/menu').registerMenu(bot);
require('./handlers/driver').registerDriver(bot);
require('./handlers/broker').registerBroker(bot);
require('./handlers/admin').registerAdmin(bot);
require('./handlers/payments').registerPayments(bot);
require('./handlers/deals').registerDeals(bot);
require('./handlers/text').registerText(bot);

bot.use(async (ctx, next) => {
  const from = ctx.from?.id ?? '?';
  const detail = ctx.message?.text || ctx.callbackQuery?.data || '';
  console.log(`[update] ${ctx.updateType} user=${from} ${detail}`);
  return next();
});

bot.catch((err, ctx) => {
  console.error(`[bot] Error for ${ctx?.updateType}:`, err.message);
});

let watchdogStarted = false;
function startBotWatchdog() {
  if (watchdogStarted) return;
  watchdogStarted = true;
  const INTERVAL_MS = 120_000;
  const MAX_FAILURES = 3;
  let failures = 0;
  const timer = setInterval(async () => {
    try {
      await bot.telegram.getMe();
      markOk();
      failures = 0;
    } catch (err) {
      failures += 1;
      markError(err.message);
      console.error(`[bot] Watchdog: getMe muvaffaqiyatsiz (${failures}/${MAX_FAILURES}) —`, err.message);
      if (failures >= MAX_FAILURES) {
        clearInterval(timer);
        console.error('[bot] Watchdog: bot uzoq vaqt javob bermayapti — chiqilmoqda');
        setTimeout(() => process.exit(1), 1000).unref();
      }
    }
  }, INTERVAL_MS);
  timer.unref();
}

(async () => {
  const { deleteWebhook } = require('./lib/botApi');
  for (let attempt = 1; attempt <= 5; attempt++) {
    await deleteWebhook();
    const err = await new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      bot
        .launch({ dropPendingUpdates: false }, () => {
          setTimeout(() => {
            console.log(`🚀 Karvon bot ishga tushdi — @${bot.botInfo?.username}`);
            markLaunched();
            startBotWatchdog();
            try {
              require('./lib/orderExpiry').startExpiryLoop();
            } catch (loopErr) {
              console.error('[bot] expiry loop:', loopErr.message);
            }
            try {
              startFeedbackLoop(bot.telegram);
            } catch (loopErr) {
              console.error('[bot] feedback loop:', loopErr.message);
            }
            try {
              startSubscriptionLoops(bot.telegram);
            } catch (loopErr) {
              console.error('[bot] subscription loops:', loopErr.message);
            }
            finish(null);
          }, 800);
        })
        .catch((launchErr) => finish(launchErr));
    });
    if (!err) return;
    try {
      await bot.stop();
    } catch {
      /* ignore */
    }
    const is409 = String(err.message).includes('409');
    console.error(`[bot] Launch urinish ${attempt}/5:`, err.message);
    if (is409 && attempt < 5) {
      console.log(`[bot] 409 conflict — ${attempt * 5}s kutib qayta uriniladi...`);
      await new Promise((r) => setTimeout(r, attempt * 5000));
      continue;
    }
    if (is409) {
      console.error("[bot] Barcha terminaldagi node jarayonlarini to'xtating:");
      console.error('       node scripts/stop-karvon.js');
    }
    process.exit(1);
  }
})();

process.on('unhandledRejection', (err) => {
  console.error('[bot] Unhandled rejection:', err?.message || err);
});
process.on('uncaughtException', (err) => {
  console.error('[bot] Uncaught exception:', err?.message || err);
});
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
