function loomIsTextPart(part) {
  return part && (part.type === "text" || part.type === "input_text" || part.type === "output_text" || !part.type) && typeof part.text === "string";
}
function loomText(content) {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  return content.filter(loomIsTextPart).map(part => part.text).join("");
}
function loomMapText(content, apply) {
  if (typeof content === "string") return apply(content);
  if (!Array.isArray(content)) return content;
  let changed = false;
  const parts = content.map(part => {
    if (!loomIsTextPart(part)) return part;
    const text = apply(part.text);
    if (text === part.text) return part;
    changed = true;
    return { ...part, text };
  });
  return changed ? parts : content;
}
function loomReplaceFloorText(content, text) {
  if (!Array.isArray(content)) return text;
  if (text === loomText(content)) return content;
  let first = true;
  const parts = loomMapText(content, () => {
    if (!first) return "";
    first = false;
    return text;
  });
  return first && text ? [...parts, {type:"text",text}] : parts;
}
function loomTruncate(content, budget) {
  if (Array.from(loomText(content)).length <= budget) return content;
  let remaining = budget, ended = false;
  return loomMapText(content, text => {
    if (ended) return "";
    const chars = Array.from(text);
    if (chars.length <= remaining) {
      remaining -= chars.length;
      return text;
    }
    ended = true;
    return chars.slice(0,remaining).join("") + "…";
  });
}
function loomOutbound(message) {
  const content = message.content !== undefined ? message.content : message.assembledText ?? message.mes ?? "";
  const out = {role: message.role || "user", content};
  for (const key of ["name","identifier","tool_calls","tool_call_id","function_call","audio","refusal","reasoning_content","reasoning_details"]) {
    if (message[key] !== undefined) out[key] = message[key];
  }
  return out;
}
