const { Markup } = require('telegraf');
const { DRIVER_WIZARD_REGIONS, BODY_TYPES, DRIVER_STATUS } = require('../config/constants');

const BTN_POST_CARGO = '📦 Yuk Joylash';
const BTN_FIND_CARGO = '⛟ Yuk Izlash';
const BTN_FIND_CARGO_LEGACY = '🚛 Yuk Izlash';
const BTN_MY_STATUS = '🪪 Shaxsiy Kabinet';
const BTN_MY_STATUS_LEGACY = '🪪 Profilim';
const BTN_SHOWCASE = '🔍 Reyslar Vitrinasi';
const BTN_ADMIN = '📊 Admin';

const BTN_LOADS = '🔍 Yuklar';
const BTN_STATUS_FREE = "🟢 Bo'shman";
const BTN_STATUS_BUSY = '🔴 Bandman';
const BTN_CABINET = '🪪 Kabinetim';
const BTN_DRIVER_SUB = '💳 Obuna';
const BTN_POST = "📦 E'lon berish";
const BTN_MY_ADS = "📋 Mening e'lonlarim";
const BTN_TARIFFS = '💳 Tariflar';
const BTN_HELP = '❓ Yordam';

const BTN_SEEKING = '🟢 Yuk qidiryapman';
const BTN_BUSY = "🔴 Yo'ldaman";
const BTN_BACK_MAIN = '↩️ Bosh menyu';

const MSG_POST_CARGO_SOON = '';

function wizardNavRow(backAction, cancelAction = 'wiz_nav_cancel') {
  const row = [];
  if (backAction) row.push(Markup.button.callback('⬅️ Orqaga', backAction));
  row.push(Markup.button.callback('❌ Bekor qilish', cancelAction));
  return row;
}

function withWizardNav(rows, backAction, cancelAction = 'wiz_nav_cancel') {
  return Markup.inlineKeyboard([...rows, wizardNavRow(backAction, cancelAction)]);
}

function brokerCarKeyboard() {
  return withWizardNav(
    [
      [
        Markup.button.callback('Fura', 'brk_car_fura'),
        Markup.button.callback('Isuzu', 'brk_car_isuzu'),
      ],
      [
        Markup.button.callback('Gazel', 'brk_car_gazel'),
        Markup.button.callback('Labo', 'brk_car_labo'),
      ],
    ],
    'brk_back',
    'brk_cancel'
  );
}

function brokerRegionKeyboard(prefix, { backAction = 'brk_back' } = {}) {
  const rows = [];
  for (let i = 0; i < DRIVER_WIZARD_REGIONS.length; i += 2) {
    rows.push(
      DRIVER_WIZARD_REGIONS.slice(i, i + 2).map((r) =>
        Markup.button.callback(r.label, `${prefix}_${r.slug}`)
      )
    );
  }
  return withWizardNav(rows, backAction, 'brk_cancel');
}

function mainMenuKeyboard({ isAdmin = false, role = 'driver', busy = false } = {}) {
  const rows =
    role === 'broker'
      ? [
          [BTN_POST, BTN_MY_ADS],
          [BTN_CABINET, BTN_TARIFFS],
          [BTN_HELP],
        ]
      : [
          [BTN_LOADS, busy ? BTN_STATUS_FREE : BTN_STATUS_BUSY],
          [BTN_CABINET, BTN_DRIVER_SUB],
          [BTN_HELP],
        ];
  if (isAdmin) rows.push([BTN_ADMIN]);
  return Markup.keyboard(rows).resize().persistent();
}

function rolePickKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("🚚 Haydovchiman — yuk qidiraman", 'pick_role_driver')],
    [Markup.button.callback("📦 Yuk beraman — mashina qidiraman", 'pick_role_broker')],
  ]);
}

function statusScreenKeyboard() {
  return Markup.keyboard([[BTN_SEEKING, BTN_BUSY], [BTN_BACK_MAIN]]).resize();
}

function driverCarKeyboard() {
  return withWizardNav(
    [
      [
        Markup.button.callback('🚚 Fura', 'drv_car_fura'),
        Markup.button.callback('🚛 Isuzu', 'drv_car_isuzu'),
      ],
      [
        Markup.button.callback('🛻 Gazel', 'drv_car_gazel'),
        Markup.button.callback('🚙 Labo', 'drv_car_labo'),
      ],
    ],
    'drv_back',
    'drv_cancel'
  );
}

function driverBodyKeyboard() {
  return withWizardNav(
    BODY_TYPES.map((b) => [Markup.button.callback(`${b.emoji} ${b.label}`, `drv_body_${b.slug}`)]),
    'drv_back',
    'drv_cancel'
  );
}

function driverNameKeyboard(tgName) {
  const short = String(tgName || 'Telegram ismimni olish').slice(0, 40);
  return withWizardNav(
    [[Markup.button.callback(`👤 ${short}`, 'drv_name_tg')]],
    'drv_back',
    'drv_cancel'
  );
}

function driverRegionKeyboard(prefix, { extra = [], backAction = 'drv_back' } = {}) {
  const rows = extra.map((row) => row);
  for (let i = 0; i < DRIVER_WIZARD_REGIONS.length; i += 2) {
    rows.push(
      DRIVER_WIZARD_REGIONS.slice(i, i + 2).map((r) =>
        Markup.button.callback(r.label, `${prefix}_${r.slug}`)
      )
    );
  }
  return withWizardNav(rows, backAction, 'drv_cancel');
}

function driverRoutePresetKeyboard() {
  return withWizardNav(
    [
      [Markup.button.callback("🌍 Butun O'zbekiston", 'drv_rt_all')],
      [Markup.button.callback("Toshkent ⇄ Farg'ona vodiysi", 'drv_rt_vodiy')],
      [Markup.button.callback('Toshkent ⇄ Samarqand / Buxoro', 'drv_rt_sam')],
      [Markup.button.callback('Toshkent ⇄ Qashqadaryo / Surxondaryo', 'drv_rt_south')],
      [Markup.button.callback("🎯 Aniq yo'nalish (O'zim tanlayman)", 'drv_rt_custom')],
    ],
    'drv_back',
    'drv_cancel'
  );
}

function cabinetInlineKeyboard(profile) {
  const busy = profile?.status === DRIVER_STATUS.BUSY;
  const statusBtn = busy
    ? Markup.button.callback("🟢 Bo'shman (Reys kutyapman)", 'driver_toggle_status')
    : Markup.button.callback("🔴 Bandman (Yo'ldaman)", 'driver_toggle_status');
  return Markup.inlineKeyboard([
    [statusBtn],
    [Markup.button.callback("🔄 Yo'nalishni o'zgartirish", 'change_route')],
    [Markup.button.callback("🔄 Hozirgi joylashuvni o'zgartirish", 'change_location')],
    [Markup.button.callback('🚚 Mashinani tahrirlash', 'edit_truck')],
    [Markup.button.callback('🔄 Rolni almashtirish', 'role_switch')],
  ]);
}

function driverPlateKeyboard() {
  return withWizardNav(
    [[Markup.button.callback('⏭ Keyinroq (ixtiyoriy)', 'drv_plate_skip')]],
    'drv_back',
    'drv_cancel'
  );
}

function brokerSummaryKeyboard({ editing = false } = {}) {
  const publish = editing
    ? Markup.button.callback('✅ Saqlash', 'brk_save_edit')
    : Markup.button.callback("✅ E'lonni joylash", 'brk_publish');
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('✏️ Mashina', 'brk_edit_car'),
      Markup.button.callback('✏️ Yuklash', 'brk_edit_from'),
    ],
    [
      Markup.button.callback('✏️ Tushirish', 'brk_edit_to'),
      Markup.button.callback('✏️ Tavsif', 'brk_edit_details'),
    ],
    [publish],
    [
      Markup.button.callback('⬅️ Orqaga', 'brk_back'),
      Markup.button.callback('❌ Bekor qilish', 'brk_cancel'),
    ],
  ]);
}

function brokerCabinetKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("📋 Mening e'lonlarim", 'broker_my_ads')],
    [Markup.button.callback('💳 Tariflar', 'pay_open_tariffs')],
    [Markup.button.callback('🔄 Rolni almashtirish', 'role_switch')],
  ]);
}

function showcaseChoiceKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("Mening marshrutim bo'yicha", 'vit_mine')],
    [Markup.button.callback('Boshqa viloyatdan qidirish', 'vit_other')],
  ]);
}

module.exports = {
  BTN_POST_CARGO,
  BTN_FIND_CARGO,
  BTN_FIND_CARGO_LEGACY,
  BTN_MY_STATUS,
  BTN_MY_STATUS_LEGACY,
  BTN_SHOWCASE,
  BTN_ADMIN,
  BTN_LOADS,
  BTN_STATUS_FREE,
  BTN_STATUS_BUSY,
  BTN_CABINET,
  BTN_DRIVER_SUB,
  BTN_POST,
  BTN_MY_ADS,
  BTN_TARIFFS,
  BTN_HELP,
  BTN_SEEKING,
  BTN_BUSY,
  BTN_BACK_MAIN,
  MSG_POST_CARGO_SOON,
  wizardNavRow,
  withWizardNav,
  mainMenuKeyboard,
  statusScreenKeyboard,
  driverCarKeyboard,
  driverBodyKeyboard,
  driverNameKeyboard,
  driverRegionKeyboard,
  driverRoutePresetKeyboard,
  cabinetInlineKeyboard,
  showcaseChoiceKeyboard,
  brokerCarKeyboard,
  brokerRegionKeyboard,
  rolePickKeyboard,
  driverPlateKeyboard,
  brokerSummaryKeyboard,
  brokerCabinetKeyboard,
};
