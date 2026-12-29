// 하루 몫을 한곳에서 정확히 센다.
//
// Durable Object 는 전 세계에 하나만 떠서 순서대로 처리하므로 몫을 넘지 않는다.
// 바깥 호출뿐 아니라 KV 읽기와 쓰기 몫도 여기서 센다.

const today = () => new Date().toISOString().slice(0, 10); // 무료 몫은 UTC 자정에 다시 찬다

/** 저장은 key → { day, n } 한 줄씩. 날이 바뀌면 그 줄을 덮어쓰므로 치울 것이 없다. */
export class QuotaCounter {
  constructor(state) {
    this.state = state;
  }

  // get 과 put 사이에 다른 await 를 넣지 않는다. 저장소를 기다리는 동안 다른 요청은 들어오지 않는다(input gate).
  async fetch(request) {
    const q = new URL(request.url).searchParams;
    const key = q.get('key');
    const limit = Number(q.get('limit'));
    const count = Number(q.get('count'));
    if (!key || !(limit > 0) || !(count > 0)) return Response.json({ error: 'bad' }, { status: 400 });

    const day = today();
    const row = await this.state.storage.get(key);
    const used = row?.day === day ? row.n : 0;
    // 몫이 찼으면 쓰지 않는다. 넘은 뒤의 요청이 저장 횟수를 태우지 않게 한다.
    if (used + count > limit) return Response.json({ ok: false, day });
    await this.state.storage.put(key, { day, n: used + count });
    return Response.json({ ok: true, day });
  }
}

// 이 isolate 가 아는 것: 몫이 찬 날(그날은 다시 안 묻는다)과, 셈이 고장났을 때 쓰는 자체 셈.
const _full = new Map(); // key → day
const _local = new Map(); // key → { day, n }

function takeLocal(key, limit, count) {
  const day = today();
  const row = _local.get(key);
  const used = row?.day === day ? row.n : 0;
  if (used + count > limit) return false;
  _local.set(key, { day, n: used + count });
  return true;
}

/**
 * 하루 몫에서 count 만큼 가져간다. 되면 true.
 * 셈을 못 하면: failClosed(돈이 드는 것)는 false. 나머지는 이 isolate 안에서 몫의 1/10 까지만 이어 간다.
 */
export async function take(env, key, limit, { count = 1, failClosed = false } = {}) {
  if (_full.get(key) === today()) return false;
  try {
    const stub = env.QUOTA.get(env.QUOTA.idFromName('daily'));
    const res = await stub.fetch(`https://quota/take?key=${key}&limit=${limit}&count=${count}`);
    if (!res.ok) throw new Error(`quota ${res.status}`);
    const { ok, day } = await res.json();
    if (ok !== true) _full.set(key, day);
    return ok === true;
  } catch (e) {
    console.warn(`quota counter failed: ${e?.message ?? e}`);
    return failClosed ? false : takeLocal(key, Math.ceil(limit / 10), count);
  }
}
