import { useRef, useState } from 'preact/hooks';
import { MAX_NOTE_CHARS } from '@islet/core';
import type { Note, NotePreview, Snapshot } from '@islet/core';
import { validateFile } from '../../drop';
import { relativeTime } from '../../format';
import { SAMPLE_NOTES } from '../../samples';
import { NoteIcon, UploadIcon, XIcon } from '../icons';
import type { TabProps } from './types';
import { NoteReview } from './NoteReview';

function foundLine(note: Note, snapshot: Snapshot): string {
  const titles = note.taskIds.map((id) => snapshot.state.tasks.find((t) => t.id === id)?.title).filter((t): t is string => Boolean(t));
  if (titles.length === 0) return note.preview.replace(/\s+/g, ' ').slice(0, 140);
  const extra = note.taskIds.length - 2;
  return `${titles.slice(0, 2).join(' · ')}${extra > 0 ? ` · +${extra} more` : ''}`;
}

interface NotesTabProps extends TabProps {
  preview: NotePreview | null;
  setPreview: (preview: NotePreview | null) => void;
}

export function NotesTab({ snapshot, client, report, preview, setPreview }: NotesTabProps) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const composedId = useRef<string | null>(null);
  const busy = sending || snapshot.runtime.agentBusy;
  const mode = snapshot.runtime.agentMode;
  const smart = mode !== 'offline';

  async function loadFile(file: File) {
    const verdict = validateFile(file);
    if (!verdict.ok) return report(new Error(verdict.reason));
    setText(await file.text());
    setFileName(file.name);
    setTitle('');
  }

  const useSample = (id: string) => {
    const sample = SAMPLE_NOTES.find((s) => s.id === id);
    if (!sample) return;
    setTitle(sample.title);
    setText(sample.text);
    setFileName(undefined);
  };

  const clear = () => {
    setText('');
    setTitle('');
    setFileName(undefined);
    if (fileInput.current) fileInput.current.value = '';
  };

  async function send(event: Event) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setSending(true);
    try {
      const next = await client.previewNote({
        ...(title.trim() ? { title: title.trim() } : {}),
        text,
        source: fileName ? 'file' : 'paste',
        ...(fileName ? { fileName } : {}),
      });
      composedId.current = next.id;
      setPreview(next);
    } catch (error) {
      report(error);
    } finally {
      setSending(false);
    }
  }

  if (preview) {
    return (
      <NoteReview key={preview.id} preview={preview} snapshot={snapshot} client={client} report={report}
        onClose={(saved) => {
          // A dropped file can be reviewed while an unrelated draft is in the composer.
          if (saved && composedId.current === preview.id) clear();
          composedId.current = null;
          setPreview(null);
        }} />
    );
  }

  return (
    <div class="tab notes-tab">
      <form class="composer" onSubmit={send}>
        <div class="samples" role="group" aria-label="Sample notes">
          <span>Try a sample</span>
          {SAMPLE_NOTES.map((sample) => (
            <button key={sample.id} type="button" class="chip-btn" disabled={sending} onClick={() => useSample(sample.id)}>
              {sample.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          class="composer-title"
          disabled={sending}
          value={title}
          onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
          placeholder="Title (optional)"
          aria-label="Note title"
          maxLength={80}
        />
        <textarea
          disabled={sending}
          value={text}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
          placeholder={'Paste meeting notes, a brain dump or a checklist…\n\n- Dana to send the contract by Friday\n- [ ] Prepare the kickoff deck'}
          aria-label="Note text"
          maxLength={MAX_NOTE_CHARS}
          rows={8}
        />
        {fileName && (
          <div class="file-chip">
            <NoteIcon size={13} /> {fileName}
            <button type="button" class="icon-btn ghost" aria-label="Remove file" disabled={sending} onClick={clear}>
              <XIcon size={12} />
            </button>
          </div>
        )}
        <div class="composer-actions">
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".txt,.md,.markdown,.text,.csv,.log,text/*"
            onChange={(e) => {
              const file = (e.target as HTMLInputElement).files?.[0];
              if (file) loadFile(file).catch(report);
            }}
          />
          <button type="button" class="btn btn-ghost" disabled={sending} onClick={() => fileInput.current?.click()}>
            <UploadIcon size={14} /> Choose file
          </button>
          <span class="agent-line" title={smart ? (mode === 'claude' ? 'Notes are sent to Claude for reading.' : 'Notes are sent to the model you connected in Settings.') : 'Connect a model in Settings for smarter reading.'}>
            <span class={`agent-dot ${smart ? 'ok' : ''}`} /> {mode === 'claude' ? 'Claude is reading' : mode === 'llm' ? 'Your model is reading' : 'Offline parser'}
          </span>
          <button type="submit" class="btn btn-primary" disabled={!text.trim() || busy}>
            {busy ? 'Reading…' : 'Extract tasks'}
          </button>
        </div>
        <p class="muted-note drop-tip">You can also drop a .txt or .md file onto the island. Review the tasks before saving.</p>
      </form>

      {snapshot.state.notes.length > 0 && (
        <section aria-label="Recent notes">
          <h3 class="section-title">Recent notes</h3>
          <ul class="list">
            {snapshot.state.notes.slice(0, 6).map((note) => (
              <li class="note-row" key={note.id}>
                <div class="note-head">
                  <strong>{note.title}</strong>
                  <span class="chip">
                    {note.taskIds.length} task{note.taskIds.length === 1 ? '' : 's'}
                  </span>
                  <time>{relativeTime(note.createdAt)}</time>
                </div>
                <p>{note.summary ?? foundLine(note, snapshot)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
