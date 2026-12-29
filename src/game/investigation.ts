import type { MissionRecord } from '../shared/types/atlas';

export type EvidenceCategory = 'document' | 'object' | 'testimony' | 'environment';
export interface EvidenceDefinition {
  id: string;
  title: string;
  category: EvidenceCategory;
  location: string;
  missionId: string;
  summary: string;
  details: string;
  environmentalContext: string;
  tags: string[];
}
export interface InvestigationState {
  clues: Record<string, { inspected: boolean; collected: boolean }>;
  links: Array<{ id: string; from: string; to: string; note: string }>;
  solvedPuzzleIds: string[];
}
export const EVIDENCE_CATALOGUE: EvidenceDefinition[] = [
  { id:'clue-double-seal', title:'The Duplicate Seal', category:'document', location:'Whitehall · Records office', missionId:'ms-whitehall-ledger', summary:'Two receipt copies carry the same seal impression, but their registry numbers differ.', details:'The wax impression is identical down to a small crescent nick. The receipt numbers were entered in separate ink batches. This suggests the copies were prepared together but registered at different times.', environmentalContext:'A desk lamp illuminates a pale ring where a heavy folder once rested. Rainwater has softened the corner of the top receipt.', tags:['duplicate','seal','whitehall'] },
  { id:'clue-courier-slip', title:'The Courier Slip', category:'document', location:'Whitehall · Café Ciel', missionId:'ms-whitehall-ledger', summary:'A delivery slip records a hand-off that is absent from the official ledger.', details:'The slip records a transfer to a records annex. The receiving signature is abbreviated, while the time field has been overwritten. The route itself is ordinary; the missing registry entry is not.', environmentalContext:'A narrow paper strip is tucked beneath a brass menu holder on a café table. The surrounding room carries the ordinary sounds of an evening service, making the overwritten time easy to overlook.', tags:['courier','transfer','time'] },
  { id:'clue-northern-annotation', title:'The Northern Annotation', category:'object', location:'Edinburgh · Old Town bookshop', missionId:'ms-edinburgh-signal', summary:'A pencilled meridian symbol links the folio to a private collection in Edinburgh.', details:'The annotation is not a map coordinate. It is a cataloguing mark used by a small private collection. A note in the margin points to a second record held by a hotel.', environmentalContext:'A thin line of dust marks where a framed print was recently moved. The bookseller has kept the marked page separate from the rest of the volume.', tags:['symbol','collection','edinburgh'] },
  { id:'clue-glass-catalogue', title:'The Missing Catalogue Entry', category:'document', location:'Westminster · Archive room', missionId:'ms-glass-archive', summary:'A catalogue index jumps over one item number without recording a withdrawal.', details:'The surrounding entries are sequential and signed. This number has neither a withdrawal stamp nor a replacement reference. A handwritten cross-reference names the Meridian folio.', environmentalContext:'The glass cabinet is clean except for one rectangular patch where a label has been removed. The room inventory lists the cabinet but not its contents.', tags:['catalogue','archive','meridian'] },
  { id:'clue-cabinet-dust-line', title:'The Cabinet Dust Line', category:'environment', location:'Westminster · Archive room', missionId:'ms-glass-archive', summary:'A clean rectangular outline in the cabinet dust shows that a labelled folio was removed recently, not during the last scheduled inventory.', details:'The dust boundary is sharp along the front edge but softened near the rear hinge. The cabinet inventory was signed before the dust pattern changed, placing the removal after the official check. The catalogue gap and the physical trace therefore describe the same missing interval.', environmentalContext:'A pale rectangle interrupts the grey dust on the lower glass shelf. One brass label clip is turned inward, and the cabinet key log has a fresh pencil mark beside the evening entry.', tags:['archive','dust-trace','removal'] },
  { id:'clue-witness-note', title:'Nadia’s Witness Note', category:'testimony', location:'Whitehall · Café', missionId:'ms-the-witness-ledger', summary:'A witness remembers the visitor as A. Vale, but the receipt uses a different name.', details:'Nadia wrote the note on the same evening as the visit. She is confident about the date and the missing book page, but explicitly marks the visitor’s surname as uncertain.', environmentalContext:'The notebook contains a pressed paper tab at the relevant page. A coffee ring crosses the margin but leaves the date legible.', tags:['witness','alias','date'] },
  { id:'clue-guest-ledger', title:'The Hotel Guest Ledger', category:'document', location:'Edinburgh · Hotel lobby', missionId:'ms-quiet-registration', summary:'The booking lists two guests, while the check-in record confirms only one arrival.', details:'The reservation was made under A. Vale. The second guest field is completed, but the arrival column is blank and has no cancellation note. This conflicts with the witness account of a single visitor.', environmentalContext:'The ledger is kept beneath a glass counter. A brass desk bell and a neat stack of blank registration cards sit beside it.', tags:['hotel','booking','contradiction'] },
];

export const INVESTIGATION_PUZZLES = [
  { id:'puzzle-document-order', title:'Reconstruct the Paper Trail', missionId:'ms-glass-archive', prompt:'Which sequence best matches the timestamps and registry marks across the courier slip, catalogue entry and duplicate seal?', requiredEvidenceIds:['clue-courier-slip','clue-glass-catalogue','clue-double-seal','clue-cabinet-dust-line'], options:[{id:'receipt-dispatch-transfer',label:'Receipt → dispatch → transfer'},{id:'dispatch-transfer-receipt',label:'Dispatch → transfer → receipt'},{id:'transfer-receipt-dispatch',label:'Transfer → receipt → dispatch'}], answerId:'dispatch-transfer-receipt', explanation:'The cabinet dust trace confirms a recent removal. The dispatch was prepared first, the transfer was recorded second, and the duplicate receipt was filed last.' },
  { id:'puzzle-contradiction', title:'The Two-Guest Contradiction', missionId:'ms-quiet-registration', prompt:'Which statement is directly contradicted by the combined records?', requiredEvidenceIds:['clue-witness-note','clue-guest-ledger'], options:[{id:'one-guest',label:'The booking named two guests, but only one checked in.'},{id:'both-arrived',label:'Both registered guests checked in.'},{id:'no-booking',label:'No booking was made under A. Vale.'}], answerId:'both-arrived', explanation:'The guest ledger contains a second guest field but no arrival record for that person. The witness note supports a single visitor, while the booking was for two.' },
];

export function createInitialInvestigationState(): InvestigationState {
  return { clues:{}, links:[], solvedPuzzleIds:[] };
}
export function inspectEvidence(state: InvestigationState, clueId: string): InvestigationState {
  if (!EVIDENCE_CATALOGUE.some((clue)=>clue.id===clueId)) return state;
  return { ...state, clues:{...state.clues,[clueId]:{inspected:true,collected:state.clues[clueId]?.collected ?? false}} };
}
export function collectEvidence(state: InvestigationState, clueId: string): InvestigationState {
  if (!EVIDENCE_CATALOGUE.some((clue)=>clue.id===clueId)) return state;
  return { ...state, clues:{...state.clues,[clueId]:{inspected:true,collected:true}} };
}
export function connectEvidence(state: InvestigationState, from: string, to: string, note: string): InvestigationState {
  if (from===to || !state.clues[from]?.collected || !state.clues[to]?.collected) return state;
  const id=[from,to].sort().join('::');
  if (state.links.some((link)=>link.id===id)) return state;
  return { ...state, links:[...state.links,{id,from,to,note:note.trim().slice(0,180)}] };
}
export function solveInvestigationPuzzle(state: InvestigationState, puzzleId: string, answerId: string): {state:InvestigationState; correct:boolean; explanation:string} {
  const puzzle=INVESTIGATION_PUZZLES.find((item)=>item.id===puzzleId);
  if (!puzzle || !puzzle.options.some((option)=>option.id===answerId)) return {state,correct:false,explanation:'Invalid puzzle selection.'};
  const evidenceReady=puzzle.requiredEvidenceIds.every((id)=>state.clues[id]?.collected);
  const correct=evidenceReady && answerId===puzzle.answerId;
  return {state:correct ? {...state,solvedPuzzleIds:state.solvedPuzzleIds.includes(puzzleId)?state.solvedPuzzleIds:[...state.solvedPuzzleIds,puzzleId]}:state,correct,explanation:correct?puzzle.explanation:!evidenceReady?'Collect and examine every required record before submitting this deduction.':'That conclusion does not fit every record. Re-read the evidence and compare the dates and entries.'};
}
export function isEvidenceAvailable(clue: EvidenceDefinition, missions: MissionRecord[]): boolean {
  return missions.some((mission)=>mission.id===clue.missionId && (mission.status==='active'||mission.status==='completed'));
}
