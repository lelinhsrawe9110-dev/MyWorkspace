import MarkdownIt from './vendor/markdown-it.esm.min.mjs';

const markdown = new MarkdownIt({ html:false, linkify:true }).disable('image');
markdown.inline.ruler.before('link','desk_wiki',(state,silent) => {
  if (!state.src.startsWith('[[',state.pos)) return false;
  const match = /^\[\[([^\]\n]+)\]\]/.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const token = state.push('desk_wiki','',0);
    const [target,...label] = match[1].split('|');
    token.meta = { target:target.trim(), label:label.join('|').trim() || target.trim() };
  }
  state.pos += match[0].length;
  return true;
});
markdown.renderer.rules.desk_wiki = (tokens,index,options,env) => {
  const {target,label} = tokens[index].meta;
  const escape = markdown.utils.escapeHtml;
  const item = resolveNote(env.records,target);
  const action = item ? 'view' : 'create-note';
  return '<button type="button" class="link wiki' + (item ? '' : ' unresolved') + '" data-action="' + action +
    '" data-id="' + escape(item?.id ?? target) + '">' + escape(label) + '</button>';
};
const normalize = value => value.trim().normalize('NFC').toLocaleLowerCase();
export function resolveNote(records,target) {
  const key = normalize(target.replace(/#.*$/,'').replace(/\.md$/i,''));
  if (!key) return;
  const notes = records.filter(item => item.kind === 'knowledge');
  for (const match of [
    item => item.folder && normalize(item.folder + '/' + item.title) === key,
    item => normalize(item.title) === key,
    item => (item.aliases ?? []).some(alias => normalize(alias) === key)
  ]) {
    const found = notes.filter(match);
    if (found.length) return found.length === 1 ? found[0] : undefined;
  }
}
export const renderNote = (text,records) => markdown.render(text,{records});
const tokensFor = text => markdown.parse(text ?? '',{}).flatMap(token => token.children ?? []);
export function noteRefs(text,records) {
  const linked = tokensFor(text).filter(token => token.type === 'desk_wiki').map(token => resolveNote(records,token.meta.target));
  return [...new Set(linked.filter(Boolean).map(item => item.id))];
}
export function noteTags(item) {
  const tags = (item.tags ?? '').split(/[\s,，]+/).map(tag => tag.replace(/^#/,''));
  for (const token of tokensFor(item.notes)) {
    if (token.type !== 'text') continue;
    for (const match of token.content.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) tags.push(match[1]);
  }
  return [...new Set(tags.filter(Boolean))];
}
