// 账号与班级模块（Supabase 版）。需要先加载 supabase-js：
//   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.100.1/dist/umd/supabase.js"></script>
// 阶段一：登录、账号、班级、老师负责的班级 → 存在 Supabase。
// 公告/功课/名单/游戏存档 → 暂时仍存在浏览器里（后续阶段再迁移）。
const Auth = (() => {
  const SB_URL = 'https://fslirdwjwewfckdyzzrr.supabase.co';
  const SB_KEY = 'sb_publishable_BGl41HJnvDH8K-rUbQqWmQ_XsHGBxrK';   // 公开的 publishable key，可以放在网页里
  const DOMAIN = 'pets.test';                                         // 学号 → 假邮箱的后缀，要和 Edge Function 一致
  const SK = 'petsStory.session';
  const START = { coins: 500, stars: 10 };                            // 学生初始金币/星星（与 index.html 一致）
  const sb = supabase.createClient(SB_URL, SB_KEY);
    // ===== 宠物交换系统 =====
  // 发起交换
  const inviteTrade = async (friendId, myPetData) => {
    const { data, error } = await sb.from('pet_trades').insert({
      challenger_id: (await sb.auth.getUser()).data.user.id,
      defender_id: friendId,
      challenger_pet: myPetData
    }).select().single();
    if (error) throw new Error(error.message);
    return data;
  };

  // 获取我收到的交换请求（别人找我换）
  const getPendingTrades = async () => {
    const { data, error } = await sb.from('pet_trades')
      .select('*').eq('defender_id', (await sb.auth.getUser()).data.user.id).eq('status', 'pending');
    if (error) throw new Error(error.message);
    return data;
  };

  // 响应交换请求 (同意或拒绝)
  const respondTrade = async (tradeId, accept, myPetData = null) => {
    const updates = { status: accept ? 'accepted' : 'rejected' };
    if (accept) updates.defender_pet = myPetData;
    const { error } = await sb.from('pet_trades').update(updates).eq('id', tradeId);
    if (error) throw new Error(error.message);
  };

  // 结算我发起的交易（看看对方同意了没，同意了就把对方的宠物拿走）
  const checkMyTrades = async () => {
    const { data, error } = await sb.from('pet_trades')
      .select('*').eq('challenger_id', (await sb.auth.getUser()).data.user.id).eq('status', 'accepted');
    if (error) return [];
    return data;
  };
  const email = code => `${String(code).trim().toLowerCase()}@${DOMAIN}`;

  // ---- 缓存：登录后从 Supabase 读来，页面代码仍然可以同步读取 ----
  const SUBJECTS = ['BC 华文', 'BM 马来文', 'BI 英文', 'MM 数学', 'SC 科学'];
  const KIND = { notice: '📢 公告', task: '🎯 任务', homework: '📚 功课' };
  const CHECKIN = '签到', CHECKIN_REWARD = { coins: 10, stars: 1 };     // 老师给学生签到一科，学生自动得到的奖励
  const clone = x => JSON.parse(JSON.stringify(x));
  const ck = r => { if (r && r.error) throw new Error(r.error.message); return r; };
  let U = [], C = [], N = [], T = [], RC = {}, SV = {}, PA = {}, H = [], WP = [], FR = [], DU = [], SKL = [];
  const LD = new Set([new Date().toLocaleDateString('sv')]);          // 已载入名单的日期
  const PH = {};                                                      // 等待上传的证明照片（dataURL）
  const uidOf = code => U.find(u => u.id === code)?.uid;
  const codeOf = uid => U.find(u => u.uid === uid)?.id;
  const users = () => U;
  const classes = () => C;

  async function refresh() {
    const rs = await Promise.all([
      sb.from('profiles').select('user_id,code,name,role,is_admin,class_id,gender,birthday'),
      sb.from('classes').select('id,name').order('created_at'),
      sb.from('teacher_classes').select('teacher_id,class_id'),
      sb.from('notices').select('*').order('created_at', { ascending: false }),
      sb.from('submissions').select('*'),
      sb.from('topics').select('*').order('created_at'),
      sb.from('topic_done').select('topic_id,student_id'),
      sb.from('records').select('day,kind,subject,student_id').in('day', [...LD]),
      sb.from('game_saves').select('user_id,data'),
      sb.from('awards').select('student_id,coins,stars').eq('claimed', false),
      sb.from('hall_of_fame').select('*').order('score', { ascending: false }),   // 封神榜：表还没建时当作空，不影响其他功能
      sb.from('wall_posts').select('*').order('created_at', { ascending: false }).limit(100),   // 留言墙（同上）
      sb.rpc('my_friends'),
      sb.rpc('my_duels'),
      sb.from('pet_skills').select('*').order('pet_type').order('unlock_level')                                                                       // 宠物技能表（表还没建时当作空）
    ]);
    rs.slice(0, 10).forEach(ck);
    const [p, c, tc, n, s, t, td, r, g, a] = rs.map(x => x.data);
    H = (rs[10].error ? [] : rs[10].data).map(x => ({ id: x.id, name: x.name, studentId: x.student_id, classLabel: x.class_label, subject: x.subject,
      exam: x.exam, score: Number(x.score), remark: x.remark, isPublic: x.is_public, createdBy: x.created_by }));
    WP = (rs[11].error ? [] : rs[11].data).map(x => ({ id: x.id, authorId: x.author_id, name: x.author_name, role: x.author_role,
      classId: x.class_id, body: x.body, time: Date.parse(x.created_at) }));
    FR = (rs[12].error ? [] : rs[12].data).map(x => ({ id: x.id, status: x.status, otherId: x.other_id, code: x.code, name: x.name,
      className: x.class_name, petLevel: x.pet_level, power: x.power, online: !!x.online }));   // online 由数据库按“2 分钟内有心跳”算好
    DU = (rs[13].error ? [] : rs[13].data).map(x => ({ id: x.id, time: Date.parse(x.created_at), iAmChallenger: x.i_am_challenger, oppName: x.opp_name,
      win: x.win, myPower: x.my_power, oppPower: x.opp_power, rounds: x.rounds, myPet: x.my_pet, oppPet: x.opp_pet, unseen: x.unseen, finished: x.finished !== false }));
    SKL = (rs[14] && !rs[14].error ? rs[14].data : []).map(x => ({ code: x.code, type: x.pet_type, name: x.name, emoji: x.emoji, unlock: x.unlock_level,
      form: x.form, descr: x.descr, hit: x.hit_rate, mult: Number(x.mult), heal: Number(x.heal_pct), max_uses: x.max_uses })); // 👈 加了 max_uses
    const tcm = {};
    tc.forEach(x => (tcm[x.teacher_id] ||= []).push(x.class_id));
    U = p.map(x => ({ uid: x.user_id, id: x.code, name: x.name, role: x.role, gender: x.gender || 'M', admin: x.is_admin, classId: x.class_id, classIds: tcm[x.user_id] || [], birthday: x.birthday || '' }));
    C = c;
    N = n.map(x => ({ id: x.id, classId: x.class_id, batch: x.batch, important: x.important, type: x.type, subject: x.subject, title: x.title,
      body: x.body, coins: x.coins, stars: x.stars, needProof: x.need_proof, date: x.created_at.slice(0, 10), subs: {} }));
    s.forEach(x => {
      const nn = N.find(y => y.id === x.notice_id), cd = codeOf(x.student_id);
      if (nn && cd) nn.subs[cd] = { status: x.status, note: x.note, photo: !!x.photo_path, time: Date.parse(x.submitted_at), reply: x.reply };
    });
    T = t.map(x => ({ id: x.id, classId: x.class_id, kind: x.kind, subject: x.subject, title: x.title, due: x.due || '', done: [] }));
    td.forEach(x => { const tt = T.find(y => y.id === x.topic_id), cd = codeOf(x.student_id); if (tt && cd) tt.done.push(cd); });
    RC = {};
    r.forEach(x => { const cd = codeOf(x.student_id); if (cd) (RC[`${x.day}|${x.kind}|${x.subject}`] ||= []).push(cd); });
    
    SV = {};
    g.forEach(x => { const cd = codeOf(x.user_id); if (cd) SV[cd] = x.data; });
    PA = {};
    a.forEach(x => { const cd = codeOf(x.student_id); if (cd) { const o = PA[cd] ||= { coins: 0, stars: 0 }; o.coins += x.coins; o.stars += x.stars; } });
  }
  const loadDay = async day => { LD.add(day); await refresh(); };

  // ---- 写入：页面代码修改缓存的副本再调用 saveXxx，这里对比差异后同步到 Supabase ----
  let Q = Promise.resolve(), pend = 0;
  function run(ops) {
    if (!ops.length) return;
    pend++;
    Q = Q.then(async () => { for (const f of ops) await f(); })
      .catch(e => { console.error(e); alert('保存失败：' + e.message + '\n页面将重新载入最新数据'); location.reload(); })
      .finally(() => { pend--; });
  }
  const busy = () => pend > 0;

  async function pushSub(nid, code, s, exists) {
    const uid = uidOf(code), key = nid + '|' + code, path = `${uid}/${nid}.jpg`;
    if (PH[key]) {
      const blob = await (await fetch(PH[key])).blob();
      ck(await sb.storage.from('proofs').upload(path, blob, { upsert: true, contentType: 'image/jpeg' }));
      delete PH[key];
    }
    const row = { status: s.status, note: s.note || '', photo_path: s.photo && s.status !== 'done' ? path : null, reply: s.reply || '', submitted_at: new Date(s.time || Date.now()).toISOString() };
    ck(exists
      ? await sb.from('submissions').update(row).eq('notice_id', nid).eq('student_id', uid)
      : await sb.from('submissions').insert({ notice_id: nid, student_id: uid, ...row }));
    // 老师批准后，证明照片已经没有用处（页面不会再显示），删除它来节省存储空间
    if (s.status === 'done' && s.photo) await sb.storage.from('proofs').remove([path]);
  }
  function diffNotices(prev, next) {
    const ops = [], pm = new Map(prev.map(n => [n.id, n])), nm = new Map(next.map(n => [n.id, n]));
    for (const n of prev) if (!nm.has(n.id)) ops.push(async () => {
      const paths = Object.entries(n.subs).filter(([, s]) => s.photo).map(([c]) => `${uidOf(c)}/${n.id}.jpg`);
      if (paths.length) await sb.storage.from('proofs').remove(paths);
      ck(await sb.from('notices').delete().eq('id', n.id));
    });
    for (const n of next) {
      const old = pm.get(n.id);
      if (!old) ops.push(async () => ck(await sb.from('notices').insert({ id: n.id, class_id: n.classId, batch: n.batch || null, important: !!n.important,
        type: n.type, subject: n.subject || '', title: n.title, body: n.body || '', coins: n.coins || 0, stars: n.stars || 0, need_proof: !!n.needProof })));
      else {
        for (const [c, s] of Object.entries(n.subs)) if (JSON.stringify(s) !== JSON.stringify(old.subs[c])) ops.push(() => pushSub(n.id, c, s, !!old.subs[c]));
        for (const c of Object.keys(old.subs)) if (!n.subs[c]) ops.push(async () => ck(await sb.from('submissions').delete().eq('notice_id', n.id).eq('student_id', uidOf(c))));
      }
    }
    return ops;
  }
  function diffTopics(prev, next) {
    const ops = [], pm = new Map(prev.map(t => [t.id, t])), nm = new Map(next.map(t => [t.id, t]));
    for (const t of prev) if (!nm.has(t.id)) ops.push(async () => ck(await sb.from('topics').delete().eq('id', t.id)));
    for (const t of next) {
      const old = pm.get(t.id);
      if (!old) ops.push(async () => ck(await sb.from('topics').insert({ id: t.id, class_id: t.classId, kind: t.kind, subject: t.subject, title: t.title, due: t.due || null })));
      const a = old ? old.done : [], add = t.done.filter(c => !a.includes(c)), del = a.filter(c => !t.done.includes(c));
      if (add.length) ops.push(async () => ck(await sb.from('topic_done').upsert(add.map(c => ({ topic_id: t.id, student_id: uidOf(c) })), { onConflict: 'topic_id,student_id', ignoreDuplicates: true })));
      if (del.length) ops.push(async () => ck(await sb.from('topic_done').delete().eq('topic_id', t.id).in('student_id', del.map(uidOf))));
    }
    return ops;
  }
  function diffRecords(prev, next) {
    const ops = [];
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      const [day, kind, subject] = key.split('|'), a = prev[key] || [], b = next[key] || [];
      const add = b.filter(c => !a.includes(c)), del = a.filter(c => !b.includes(c));
      if (add.length) ops.push(async () => ck(await sb.from('records').upsert(add.map(c => ({ day, kind, subject, student_id: uidOf(c) })), { onConflict: 'day,kind,subject,student_id', ignoreDuplicates: true })));
      if (del.length) ops.push(async () => ck(await sb.from('records').delete().eq('day', day).eq('kind', kind).eq('subject', subject).in('student_id', del.map(uidOf))));
      // 签到 / 默写 / 功课：自动发经验奖励，取消勾选就扣回
      const isCheckin = (kind === CHECKIN);
      const isDictation = (kind === '默写'); // 👈 分开：默写
      const isHomework = (kind === '功课');  // 👈 分开：功课

      if (isCheckin || isDictation || isHomework) {
        const rows = [...add.map(c => [c, 1]), ...del.map(c => [c, -1])];
  
        // 👈 分别设定金币和经验
        let expReward = 0, coinReward = 0;
        if (isCheckin) { expReward = 20; coinReward = CHECKIN_REWARD.coins; }
        if (isDictation) { expReward = 20; coinReward = 50; }
        if (isHomework) { expReward = 30; coinReward = 20; }
  
        for (const [c, sign] of rows) {
          const o = PA[c] ||= { coins: 0, stars: 0 };
          o.coins += sign * coinReward;
          if (isCheckin) o.stars += sign * CHECKIN_REWARD.stars;
        }
  
        if (rows.length) {
          ops.push(async () => {
            const insertData = rows.map(([c, sign]) => ({
              student_id: uidOf(c), 
              coins: sign * coinReward,  // 👈 存入动态金币
              stars: isCheckin ? sign * CHECKIN_REWARD.stars : 0, 
              exp: sign * expReward, 
              note: `${kind}：${subject}` 
            }));
            ck(await sb.from('awards').insert(insertData));
          });
        }
      }
    }
    return ops;
  }
  const notices = () => clone(N), topics = () => clone(T), records = () => clone(RC);
  const saveNotices = next => { const ops = diffNotices(N, next); N = clone(next); run(ops); };
  const saveTopics = next => { const ops = diffTopics(T, next); T = clone(next); run(ops); };
  const saveRecords = next => { const ops = diffRecords(RC, next); RC = clone(next); run(ops); };
  // 提交记录统一成 {status:'pending'|'done'|'rejected', note, photo, time, reply}
  const sub = (n, id) => { const v = n.subs[id]; return typeof v === 'string' ? { status: v } : (v || null); };

  // ---- 证明照片（存在私有存储桶 proofs；老师查看时生成 1 小时有效的临时链接） ----
  const setProof = (nid, code, dataUrl) => { PH[nid + '|' + code] = dataUrl; };
  const delProof = (nid, code) => { delete PH[nid + '|' + code]; };
  async function proofUrl(nid, code) {
    const { data, error } = await sb.storage.from('proofs').createSignedUrl(`${uidOf(code)}/${nid}.jpg`, 3600);
    return error ? null : data.signedUrl;
  }

  // ---- 奖励：老师发放 → 学生领取 ----
  function grant(code, coins, stars, note, exp = 0) {
    if (!coins && !stars && !exp) return;
    const o = PA[code] ||= { coins: 0, stars: 0, exp: 0 };
    o.coins += coins; o.stars += stars; o.exp += exp;
    run([async () => ck(await sb.from('awards').insert({ student_id: uidOf(code), coins, stars, exp, note: note || '' }))]);
  }
  
  async function claimAwards() {
    const { data, error } = await sb.from('awards').update({ claimed: true }).eq('claimed', false).select('coins,stars,exp,note');
    if (error) throw new Error(error.message);
    return data || [];
  }
  const pendingAward = code => PA[code] || null;

  // ---- 游戏存档：学生读写自己的；老师读自己班学生的 ----
  const loadSave = code => SV[code] ? clone(SV[code]) : null;
  async function fetchMySave() {
    const { data: { user } } = await sb.auth.getUser();
    const { data, error } = await sb.from('game_saves').select('data').eq('user_id', user.id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? data.data : null;
  }
  let pushTimer;
  function pushMySave(obj, now, extra) {
    clearTimeout(pushTimer);
    const go = async () => {
      try {
        const { data: { session } } = await sb.auth.getSession();
        if (session) ck(await sb.from('game_saves').upsert({ user_id: session.user.id, data: obj, updated_at: new Date().toISOString(), ...(extra || {}) }));
      } catch (e) { console.warn('存档同步失败', e.message); }
    };
    if (now) return go();
    pushTimer = setTimeout(go, 1500);
  }
  // ---- 留言墙：同班或全部班级 ----
  const wall = () => clone(WP);
  const postWall = (body, classId) => wrap(sb.from('wall_posts').insert({ body, class_id: classId || null }));
  const delPost = id => wrap(sb.from('wall_posts').delete().eq('id', id));

  // ---- 好友：申请 / 同意 / 删除 / 送礼物（规则都在数据库函数里，前端绕不过去） ----
  const friends = () => clone(FR);
  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) throw new Error(error.message);
    await refresh();
    return data;
  }
  const friendRequest = code => rpc('friend_request', { p_code: code });
  const friendRespond = (id, accept) => rpc('friend_respond', { p_id: id, p_accept: accept });
  const friendRemove = id => rpc('friend_remove', { p_id: id });
  const sendGiftCoins = (otherId, amount) => rpc('send_gift_coins', { p_friend: otherId, p_amount: amount });
  const sendGiftItem = (otherId, name) => rpc('send_gift_item', { p_friend: otherId, p_name: name });
    // ---- 好友单挑 ----
  const duels = () => clone(DU);
  const skills = () => clone(SKL);                         // 宠物技能表（按品种、解锁等级排好序）
  const skillByCode = code => SKL.find(s => s.code === Number(code)) || null;
  const inviteDuel = otherId => rpc('duel_invite', { p_friend: otherId });
  const duelAction = (duelId, skill) => rpc('duel_action', { p_duel_id: duelId, p_skill: skill });
  const duelForfeit = async duelId => {                    // 认输：对手获胜
    const { error } = await sb.rpc('duel_forfeit', { p_duel_id: duelId });
    if (error) throw new Error(error.message);
  };
  // 删除旧的 duelsSeen，换成更新对战状态
  const duelUpdateHP = (duelId, aHp, bHp, winner) => rpc('duel_update_hp', { p_duel_id: duelId, p_a_hp: aHp, p_b_hp: bHp, p_winner: winner });
  
  const updateHeartbeat = async () => {                    // 心跳：让好友看到我在线（用服务器时间，不受手机时钟影响）
    try {
      const { error } = await sb.rpc('touch_last_seen');
      if (error) throw error;
    } catch (_) {                                            // 数据库函数还没建好时的备用做法
      try {
        const { data: { user } } = await sb.auth.getUser();
        if (user) await sb.from('game_saves').update({ last_seen: new Date().toISOString() }).eq('user_id', user.id);
      } catch (e) { /* 静默 */ }
    }
  };
  async function claimGiftItems() {                       // 领取好友送的配件
    const { data, error } = await sb.rpc('claim_gift_items');
    if (error) throw new Error(error.message);
    return data || [];
  }

  const saveKey = id => 'petsStory.save.' + id;                       // 本机备份用

  // ---- 会话 ----
  const session = () => { try { return JSON.parse(localStorage.getItem(SK)); } catch { return null; } };
  const setSession = u => localStorage.setItem(SK, JSON.stringify({ id: u.id, name: u.name, role: u.role }));
  const ready = (async () => {                                        // 每个页面加载时：确认已登录并载入资料
    try {
      const { data } = await sb.auth.getSession();
      if (!data.session) {
        localStorage.removeItem(SK);
        if (!/login\.html$/.test(location.pathname)) location.replace('login.html');
        return;
      }
      await refresh();
      const me = U.find(x => x.uid === data.session.user.id);
      if (me) setSession(me);
    } catch (e) { alert('连接服务器失败：' + e.message); throw e; }
  })();
  async function login(id, pw, role) {
    const { error } = await sb.auth.signInWithPassword({ email: email(id), password: pw });
    if (error) return null;
    await refresh();
    const { data: { user } } = await sb.auth.getUser();
    const u = U.find(x => x.uid === user.id);
    if (!u || u.role !== role) { await sb.auth.signOut(); return null; }
    setSession(u); return u;
  }
  const logout = () => sb.auth.signOut().finally(() => { localStorage.removeItem(SK); location.href = 'login.html'; });
  const guard = role => {                                             // 页面入口检查：身份不对就回登录页
    const s = session();
    if (!s || s.role !== role) { location.replace('login.html'); return null; }
    return s;
  };

  // ---- 班级 / 账号管理（权限由数据库的 RLS 和 Edge Function 把关） ----
  const wrap = async p => {
    const { error } = await p;
    if (error) throw new Error(error.code === '23505' ? '名称或账号已存在' : error.message);
    await refresh();
  };
  const addClass = name => wrap(sb.from('classes').insert({ name }));
  const delClass = id => wrap(sb.from('classes').delete().eq('id', id));
  const moveStudent = (uid, classId) => wrap(sb.from('profiles').update({ class_id: classId }).eq('user_id', uid));
  const setTeacherClass = (uid, classId, on) => wrap(on
    ? sb.from('teacher_classes').insert({ teacher_id: uid, class_id: classId })
    : sb.from('teacher_classes').delete().eq('teacher_id', uid).eq('class_id', classId));
  async function changeMyPassword(password) {
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new Error(error.message);
  }
  // 一键升班：moves = [{ to: 目标班级id, uids: [学生id...] }]，在数据库里一次完成，失败就整体回滚
  async function promote(moves) {
    const { data, error } = await sb.rpc('promote_students', { moves });
    if (error) throw new Error(error.message);
    await refresh();
    return data;
  }
  // ---- 封神榜 ----
  const hall = () => clone(H);
  const addHall = row => wrap(sb.from('hall_of_fame').insert(row));
  const delHall = id => wrap(sb.from('hall_of_fame').delete().eq('id', id));
  const setHallPublic = (id, on) => wrap(sb.from('hall_of_fame').update({ is_public: on }).eq('id', id));
  // 调用 Edge Function：createStudent / createTeacher / updateUser / resetPassword / deleteUser
  async function call(action, payload) {
    const { data, error } = await sb.functions.invoke('admin-users', { body: { action, ...payload } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch (_) { /* ignore */ }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    await refresh();
    return data;
  }

  return { sb, refresh, loadDay, busy, call, promote, wall, postWall, delPost, friends, friendRequest, friendRespond, friendRemove, sendGiftCoins, sendGiftItem, claimGiftItems, duels, skills, skillByCode, inviteDuel, duelAction, duelForfeit, duelUpdateHP, updateHeartbeat, CHECKIN, CHECKIN_REWARD, hall, addHall, delHall, setHallPublic, addClass, delClass, moveStudent, setTeacherClass, changeMyPassword,
    users, classes, ready, session, login, logout, guard, START, SUBJECTS, KIND, saveKey,
    notices, saveNotices, topics, saveTopics, records, saveRecords, sub, setProof, delProof, proofUrl,
    grant, claimAwards, pendingAward, loadSave, fetchMySave, pushMySave, inviteTrade, getPendingTrades, respondTrade, checkMyTrades };
})();
