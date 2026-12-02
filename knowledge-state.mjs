import {createHash} from 'node:crypto';

export function knowledgeSourceKey(note,records) {
  const source = records.find(item=>item.id === note.archiveSource) || note;
  return createHash('sha256').update(JSON.stringify({
    title:note.title,notes:note.notes || '',link:note.link || '',
    sourceTitle:source.title,sourceNotes:source.notes || '',sourceLink:source.link || '',
    files:(note.files || []).map(file=>file.id).sort()
  })).digest('hex');
}
export function needsKnowledgeAI(note,records) {
  if (note.kind !== 'knowledge') return false;
  const source = records.find(item=>item.id === note.archiveSource) || note;
  if (![source.notes,source.link,note.notes,note.link].some(value=>value?.trim()) && !note.files?.length) return false;
  return note.expansionStatus !== 'ready' || note.aiSourceKey !== knowledgeSourceKey(note,records);
}
