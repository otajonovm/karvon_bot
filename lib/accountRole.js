const { ROLES } = require('../config/constants');
const { getUserById, setUserRole } = require('./users');
const { getDriverProfile } = require('./drivers');
const { getBrokerByUserId } = require('./brokers');
const { hasRouteProfile } = require('./statusPanel');
const { inferRole } = require('./roles');

async function resolveAccount(userId) {
  const user = await getUserById(userId);
  let profile = null;
  let broker = null;
  try {
    profile = await getDriverProfile(userId);
  } catch {
    profile = null;
  }
  try {
    broker = await getBrokerByUserId(userId);
  } catch {
    broker = null;
  }
  const role = inferRole({
    userRole: user?.role,
    hasDriverProfile: hasRouteProfile(profile),
    hasBroker: Boolean(broker),
  });
  return { user, profile, broker, role };
}

async function rememberInferredRole(userId, account) {
  if (!account?.user?.phone || account.user.role || !account.role) return account;
  const dbRole = account.role === 'driver' ? ROLES.DRIVER : ROLES.CLIENT;
  await setUserRole(userId, dbRole);
  account.user = { ...account.user, role: dbRole };
  return account;
}

module.exports = { resolveAccount, rememberInferredRole };
