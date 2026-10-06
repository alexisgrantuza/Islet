import { useRef, useState } from 'preact/hooks';
import { MAX_NOTE_CHARS } from '@islet/core';
import type { Note, Snapshot } from '@islet/core';
import { relativeTime } from '../../format';
import { SAMPLE_NOTES } from '../../samples';
import { NoteIcon, UploadIcon, XIcon } from '../icons';
import type { TabProps } from './types';

const MAX_FILE_BYTES = 1_000_000;
const TEXT_FILE = /\.(txt|md|markdown|text|csv|log)$/i;

function foundLine(note: Note, snapshot: Snapshot): string {
  const titles = note.taskIds.map((id) => snapshot.state.tasks.find((t) => t.id === id)?.title).filter((t): t is string => Boolean(t));
  if (titles.length === 0) return note.taskIds.length === 0 ? 'No tasks found in this note.' : note.preview.replace(/\s+/g, ' ').slice(0, 140);
  const extra = note.taskIds.length - 2;
  return `${titles.slice(0, 2).join(' · ')}${extra > 0 ? ` · +${extra} more` : ''}`;
}

export function NotesTab({ snapshot, client, report }: TabProps) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState<string | undefined>();
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = sending || snapshot.runtime.agentBusy;
  const mode = snapshot.runtime.agentMode;
  const smart = mode !== 'offline';

  async function loadFile(file: File) {
    if (file.size > MAX_FILE_BYTES) return report(new Error('That file is over 1 MB. Paste the relevant part instead.'));
    if (!TEXT_FILE.test(file.name) && !file.type.startsWith('text/')) {
      return report(new Error('Only text files work for now (.txt or .md). For other formats, paste the text.'));
    }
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
      await client.addNote({
        ...(title.trim() ? { title: title.trim() } : {}),
        text,
        source: fileName ? 'file' : 'paste',
        ...(fileName ? { fileName } : {}),
      });
      clear();
    } catch (error) {
      report(error);
    } finally {
      setSending(false);
    }
  }

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) loadFile(file).catch(report);
  };

  return (
    <div
      class={`tab notes-tab ${dragging ? 'dragging' : ''}`}
      onDragEnter={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={drop}
    >
      <form class="composer" onSubmit={send}>
        <div class="samples" role="group" aria-label="Sample notes">
          <span>Try a sample</span>
          {SAMPLE_NOTES.map((sample) => (
            <button key={sample.id} type="button" class="chip-btn" onClick={() => useSample(sample.id)}>
              {sample.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          class="composer-title"
          value={title}
          onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
          placeholder="Title (optional)"
          aria-label="Note title"
          maxLength={80}
        />
        <textarea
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
            <button type="button" class="icon-btn ghost" aria-label="Remove file" onClick={clear}>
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
          <button type="button" class="btn btn-ghost" onClick={() => fileInput.current?.click()}>
            <UploadIcon size={14} /> Choose file
          </button>
          <span class="agent-line" title={smart ? (mode === 'claude' ? 'Notes are sent to Claude for reading.' : 'Notes are sent to the model you connected in Settings.') : 'Connect a model in Settings for smarter reading.'}>
            <span class={`agent-dot ${smart ? 'ok' : ''}`} /> {mode === 'claude' ? 'Claude is reading' : mode === 'llm' ? 'Your model is reading' : 'Offline parser'}
          </span>
          <button type="submit" class="btn btn-primary" disabled={!text.trim() || busy}>
            {busy ? 'Reading…' : 'Extract tasks'}
          </button>
        </div>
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
      {dragging && <div class="drop-hint">Drop a text file to read it</div>}
    </div>
  );
}
