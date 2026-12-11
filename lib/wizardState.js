const { getSupabase } = require('./supabase');

const FLOWS = {
  PROFILE: 'profile',
  BROKER: 'broker',
  FLAGS: 'flags',
  BROADCAST: 'broadcast',
};

const memory = new Map();
const loaded = new Set();

function memKey(userId, flow) {
  return `${userId}:${flow}`;
}

async function ensureLoaded(userId) {
  if (!userId || loaded.has(userId)) return;
  loaded.add(userId);
  try {
    const { data, error } = await getSupabase()
      .from('bot_sessions')
      .select('flow, state')
      .eq('user_id', userId);
    if (error) {
      if (!/bot_sessions|relation|schema/i.test(error.message)) {
        console.error('[session] load:', error.message);
      }
      return;
    }
    for (const row of data || []) {
      if (row?.flow) memory.set(memKey(userId, row.flow), row.state || {});
    }
  } catch (err) {
    console.error('[session] load:', err.message);
  }
}

function get(userId, flow) {
  return memory.get(memKey(userId, flow)) || null;
}

function set(userId, flow, state) {
  memory.set(memKey(userId, flow), state);
  persist(userId, flow, state);
  return state;
}

function clear(userId, flow) {
  memory.delete(memKey(userId, flow));
  persist(userId, flow, null);
}

function getFlags(userId) {
  return get(userId, FLOWS.FLAGS) || {};
}

function patchFlags(userId, patch) {
  return set(userId, FLOWS.FLAGS, { ...getFlags(userId), ...patch });
}

function persist(userId, flow, state) {
  let run;
  try {
    const supabase = getSupabase();
    run = state
      ? supabase.from('bot_sessions').upsert(
          {
            user_id: userId,
            flow,
            state,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,flow' }
        )
      : supabase.from('bot_sessions').delete().eq('user_id', userId).eq('flow', flow);
  } catch (err) {
    console.error('[session] save:', err.message);
    return;
  }
  Promise.resolve(run)
    .then(({ error }) => {
      if (error && !/bot_sessions|relation|schema/i.test(error.message)) {
        console.error('[session] save:', error.message);
      }
    })
    .catch((err) => console.error('[session] save:', err.message));
}

module.exports = {
  FLOWS,
  ensureLoaded,
  get,
  set,
  clear,
  getFlags,
  patchFlags,
};
