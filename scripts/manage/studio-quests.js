// studio-quests.js: the quests of the studio, from what the desk's own data says is waiting. The computer, the phone and
// the arrows in the room all read this one list, so they always agree, and a quest is gone the moment its work is done.

import { POINTS, PACK } from './game.js';

// Everything there is to do, the ones where somebody waits or money is due first. main: a person or a payment waits on
// him, or it's the next video. Those get an arrow in the room. The rest (sorting, vetting) can always wait: a side quest.
// say: the same in one line, for the daruma on the computer
export function quests({ mail = [], review = 0, turns = [], video = null, unvetted = 0, toInvoice = [] }) {
  const list = []; const add = (id, main, points, name, note, say) => list.push({ id, main, points, name, note, say });
  if (toInvoice.length) add('bank', true, POINTS.invoiced, toInvoice.length === 1 ? 'Send an invoice' : `Send ${toInvoice.length} invoices`, 'The work is delivered', 'You can send an invoice!');
  if (mail.length) add('mail', true, POINTS.reply, mail.length === 1 ? 'Answer one email' : `${mail.length} emails to answer`, mail[0].note, mail.length === 1 ? 'Somebody wrote to you!' : `${mail.length} people wrote to you!`);
  else if (turns.length) add('phone', true, POINTS.reply, turns.length === 1 ? 'Answer one brand' : `${turns.length} brands to answer`, turns[0].note, turns.length === 1 ? 'A brand is waiting for you.' : `${turns.length} brands are waiting for you.`);
  if (review) add('desk', false, POINTS.clear, review > PACK ? `Open a pack of ${PACK}` : `Clear ${review} from Review`, review > PACK ? `${review} waiting, ten is plenty for one night` : 'Then the desk is clear', 'The paper pile could use a look.');
  if (video) add('camera', true, video.points || POINTS.script, video.step, video.title, `${video.step}. You’ve got this!`);
  if (unvetted) add('research', false, POINTS.vet, 'Look into one brand', `${unvetted} not checked yet`, 'Shall we look into a brand?');
  return list;
}
