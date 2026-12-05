// Old chats keep 主角信息 and NPC漂泊者 at the root. New chats use 玩家 and 世界.
function flag(value) {
  if ([true, 1, '1', '是', 'true'].includes(value)) return true;
  if ([false, 0, '0', '否', 'false'].includes(value)) return false;
  return null;
}

function variant(value) {
  const s = String(value ?? '').trim().toLowerCase();
  if (['男', '男性', '男漂', 'male', 'm'].includes(s)) return 'm';
  if (['女', '女性', '女漂', 'female', 'f'].includes(s)) return 'f';
  return 'neutral';
}

export function roverVariant(state) {
  const player = state?.玩家 ?? state?.主角信息 ?? {};
  const npc = state?.世界?.NPC漂泊者 ?? state?.NPC漂泊者 ?? {};
  const playerIsRover = flag(player.是否是漂泊者);
  if (playerIsRover === true) return variant(player.性别);
  if (flag(npc.是否存在) === true) return variant(npc.性别);
  const listed = variant((state?.角色 ?? state?.女性角色)?.漂泊者?.性别);
  if (flag(npc.是否存在) !== false && listed !== 'neutral') return listed;
  return playerIsRover === false ? 'neutral' : variant(player.性别);
}


export function playerIsRover(state) { return flag((state?.玩家 ?? state?.主角信息)?.是否是漂泊者) === true; }
