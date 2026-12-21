import { ReviewConflicts } from './editor/conflict-review';
import type { Conflict,Choices } from './document/merge-review';
import { InsertEquationButton, useTextareaEquation } from './editor/canvas-equation';
import { LinkEditor } from './link-editor';
import { insertTextLink } from './text-links';
import type { SectionLinkTarget } from './section-link-targets';
import { useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Check, Type, Maximize2, Minimize2 } from 'lucide-react';

export function TextEditDialog({
  open,
  value,
  onChange,
  onSave,
  onCancel,
  busy = false,
  error,
  maxLength = 12000,
  conflict,
  pages = [],
  currentPage,
  sections,
}: {
  open: boolean;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  busy?: boolean;
  error?: string;
  maxLength?: number;
  pages?: [string,string][];
  currentPage?: string;
  sections?: (href:string) => SectionLinkTarget[];
  conflict?: { items:Conflict[]; revision:number; onRebase: (choices:Choices) => void };
}) {
  const [expanded, setExpanded] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const equation = useTextareaEquation(input,value,onChange,maxLength);
  const selection = useRef({start:0,end:0});
  const [linkOpen,setLinkOpen]=useState(false), [link,setLink]=useState(''), [linkError,setLinkError]=useState('');
  const [previousOpen,setPreviousOpen]=useState(open);
  const [pendingLink,setPendingLink]=useState(false);
  if(previousOpen!==open){setPreviousOpen(open);setLinkOpen(false);setLink('');setLinkError('');setPendingLink(false);}
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (!next && !busy && details.reason !== 'outside-press') onCancel();
      }}
    >
      <DialogContent
        className={
          'studio-dialog studio-text-dialog' +
          (expanded ? ' studio-text-expanded' : '') + (linkOpen ? ' studio-text-link-open' : '')
        }
        initialFocus={input}
        showCloseButton={!busy}
      >
        <DialogTitle>
          <Type size={20} /> Edit text
        </DialogTitle>
        <DialogDescription>
          Edit text, or select words and choose Link selected text to link to a page or section.
        </DialogDescription>
        <button
          className="studio-text-expand"
          aria-label={
            expanded ? 'Restore text editor size' : 'Expand text editor'
          }
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}{' '}
          {expanded ? 'Restore size' : 'Expand editor'}
        </button>
        <textarea
          ref={input}
          aria-label="Text content"
          value={value}
          maxLength={maxLength}
          disabled={busy}
          spellCheck
          onSelect={event => { if(document.activeElement===event.currentTarget) selection.current={start:event.currentTarget.selectionStart,end:event.currentTarget.selectionEnd}; }}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if(e.altKey && e.key==='=' && !e.nativeEvent.isComposing) {
              e.preventDefault();e.stopPropagation();equation.open();return;
            }
            if (e.key === 'Escape' && !busy && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onCancel();
            }
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === 'Enter' &&
              !busy &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if(!conflict && value.length<=maxLength)onSave();
            }
            e.stopPropagation();
          }}
        />
        <div className="studio-text-insert">
          <InsertEquationButton open={equation.open} disabled={busy} />
          <button type="button" disabled={busy} onClick={()=>{ if(!linkOpen && input.current) selection.current={start:input.current.selectionStart,end:input.current.selectionEnd}; setLinkOpen(v=>!v); setLinkError(''); setPendingLink(false); }}>Link selected text</button>
        </div>
        {equation.popup}
        {linkOpen && <div className="studio-text-link-panel">
          <LinkEditor currentPage={currentPage} value={link} onChange={setLink} pages={pages} sections={sections} onPending={setPendingLink} disabled={busy} optional={false}/>
          <button type="button" disabled={busy || !link || pendingLink} onClick={()=>{
            const {start,end}=selection.current;
            if(end<=start){setLinkError('Select the words you want to link in the text above.');return;}
            const next=insertTextLink(value,start,end,link);
            if(next===value){setLinkError('Select text within one paragraph and choose a valid destination.');return;}
            if(next.length>maxLength){setLinkError('This link would exceed the text length limit.');return;}
            onChange(next);setLinkOpen(false);setLinkError('');requestAnimationFrame(()=>input.current?.focus());
          }}>Insert link</button>
          {linkError && <p role="alert">{linkError}</p>}
        </div>}
        <div className="studio-text-meta">
          <span>Ctrl / ⌘ + Enter to save</span>
          <span>
            {value.length.toLocaleString()} / {maxLength.toLocaleString()}
          </span>
        </div>
        {error && (
          <p className="studio-text-error" role="alert">
            {error}
          </p>
        )}
        {conflict && (
          <div className="studio-text-conflict">
            <strong>Some edits overlap.</strong>
            <ReviewConflicts items={conflict.items} revision={conflict.revision} disabled={busy} onResolve={conflict.onRebase}/>
          </div>
        )}
        <div className="studio-dialog-actions">
          <button disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="studio-primary" disabled={busy||!!conflict||value.length>maxLength} onClick={onSave}>
            <Check size={15} /> {busy ? 'Saving…' : 'Save text'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
