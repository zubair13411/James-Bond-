import { useState } from 'react';
import { X, Plus } from 'lucide-react';
import type { JournalEntry, NpcProfile } from '../../shared/types/atlas';
import { GAME_BRAND } from '../../shared/constants/brand';

interface JournalPanelProps {
  entries: JournalEntry[];
  npcs: NpcProfile[];
  onAddNote: (title: string, body: string) => void;
  onClose: () => void;
}

export function JournalPanel({ entries, npcs, onAddNote, onClose }: JournalPanelProps) {
  const [filter, setFilter] = useState<'all' | 'location' | 'character' | 'discovery' | 'event' | 'note'>('all');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  const visible = entries.filter((e) => (filter === 'all' ? true : e.kind === filter));

  const submitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim()) return;
    onAddNote(noteTitle.trim(), noteBody.trim());
    setNoteTitle('');
    setNoteBody('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Field Journal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[960px] h-[min(680px,90vh)] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Journal
            </h2>
            <p className="text-xs text-[#8F8A7F] mt-0.5">
              Locations, characters, discoveries, events, and personal field notes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close journal"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-6 py-3 bg-[#0B0D11] border-b border-[#F1ECE2]/10">
          {(['all', 'location', 'character', 'discovery', 'event', 'note'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`px-3 py-1.5 text-xs capitalize cursor-pointer whitespace-nowrap ${
                filter === k ? 'bg-[#C6A667] text-[#08090B] font-semibold' : 'bg-[#181B21] text-[#CFC7B8] hover:text-[#F1ECE2]'
              }`}
            >
              {k}
            </button>
          ))}
        </div>

        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          <div className="flex-1 overflow-y-auto atlas-scroll p-6 divide-y divide-[#F1ECE2]/10">
            {filter === 'character' ? (
              npcs.map((n) => (
                <article key={n.id} className="py-4 first:pt-0">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-base font-semibold text-[#F1ECE2]">{n.name}</h3>
                    <span className="text-xs text-[#C6A667] tabular-nums">
                      Trust {n.trustScore} · {n.encounters} encounters
                    </span>
                  </div>
                  <div className="text-xs text-[#8F8A7F] mt-0.5">
                    {n.role} · {n.category}
                  </div>
                  <p className="mt-2 text-xs text-[#CFC7B8]">{n.personality}</p>
                  <div className="mt-1.5 text-[11px] text-[#8F8A7F]">{n.scheduleSummary}</div>
                </article>
              ))
            ) : visible.length > 0 ? (
              visible.map((entry) => (
                <article key={entry.id} className="py-4 first:pt-0">
                  <div className="flex items-center justify-between gap-3 text-[11px] text-[#8F8A7F]">
                    <span className="capitalize text-[#C6A667]">{entry.kind}</span>
                    <span className="tabular-nums">{entry.timestamp.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-[#F1ECE2]">{entry.title}</h3>
                  <div className="text-xs text-[#8F8A7F]">{entry.subtitle}</div>
                  <p className="mt-2 text-sm leading-relaxed text-[#CFC7B8]">{entry.body}</p>
                </article>
              ))
            ) : (
              <div className="text-sm text-[#8F8A7F] py-6">No entries recorded under this filter yet.</div>
            )}
          </div>

          <form
            onSubmit={submitNote}
            className="w-full lg:w-[300px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#F1ECE2]/12 bg-[#0B0D11] p-5 flex flex-col gap-3"
          >
            <div className="text-xs font-medium text-[#C6A667]">Add Field Note</div>
            <label htmlFor="journal-note-title" className="sr-only">Note title</label>
            <input
              id="journal-note-title"
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Title"
              className="px-3 py-2 text-xs bg-[#101216] border border-[#F1ECE2]/16 text-[#F1ECE2] placeholder:text-[#8F8A7F]"
            />
            <label htmlFor="journal-note-body" className="sr-only">Note body</label>
            <textarea
              id="journal-note-body"
              rows={4}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Observation or landmark note..."
              className="px-3 py-2 text-xs bg-[#101216] border border-[#F1ECE2]/16 text-[#F1ECE2] placeholder:text-[#8F8A7F] resize-none"
            />
            <button
              type="submit"
              className="flex items-center justify-center gap-1.5 py-2.5 bg-[#C6A667] text-[#08090B] text-xs font-semibold hover:bg-[#DFC389] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Note</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
