export function planToolDeletion(records,input) {
  return planDeletion(records,input,['tool','release']);
}
export function planTaskDeletion(records,input) {
  return planDeletion(records,input,['schedule','project']);
}
function planDeletion(records,input,kinds) {
  const tool = records.find(item=>item.id === input.id);
  if (!tool || !kinds.includes(tool.kind)) throw Error('记录已不存在或类型无效，请刷新列表');
  const selected = new Set([tool.id]);
  if (tool.kind === 'tool') {
    for (const item of records) {
      if (item.kind === 'release' && item.parent === tool.id) selected.add(item.id);
    }
  }
  const removed = records.filter(item=>selected.has(item.id));
  const survivors = records.filter(item=>!selected.has(item.id)).map(item=>({
    ...item,
    ...(selected.has(item.parent) ? {parent:''} : {}),
    ...(selected.has(item.archiveSource) ? {archiveSource:''} : {})
  }));
  const retained = new Set(survivors.flatMap(item=>(item.files ?? []).map(file=>file.id)));
  const orphaned = new Map(removed.flatMap(item=>(item.files ?? [])
    .filter(file=>!retained.has(file.id)).map(file=>[file.id,file.name])));
  return {selected,removed,survivors,orphaned};
}
