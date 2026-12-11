const { ROLES } = require('../config/constants');

/**
 * Saqlangan rol birinchi. Bo'lmasa haydovchi profili, keyin broker yozuvi.
 * @returns {'driver'|'broker'|null}
 */
function inferRole({ userRole, hasDriverProfile = false, hasBroker = false } = {}) {
  if (userRole === ROLES.DRIVER) return 'driver';
  if (userRole === ROLES.CLIENT) return 'broker';
  if (hasDriverProfile) return 'driver';
  if (hasBroker) return 'broker';
  return null;
}

module.exports = { inferRole };
