import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ImageCropEditor } from './image-crop';
import {
  pictureTarget,
  updatePicture,
  pictureAt,
  type Picture,
} from './picture-target';
import type { QuickTools } from './brief/canvas-selection';
import { uploadMedia } from '../upload-media';
import { mediaTypes } from '../media-format';
import { insertPreview, insertTarget, type Preview } from './insert-drag';
import type { StudioController } from './use-studio-controller';

const extension = (name: string) => name.split('.').pop()?.toLowerCase() || '';
function kindFor(type: string) {
  if (!Object.values(mediaTypes).includes(type)) return;
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  if (type === 'application/pdf') return 'pdf';
  if (type === 'model/gltf-binary') return 'model';
}
type MediaFile = { file: File; kind: NonNullable<ReturnType<typeof kindFor>> };
function mediaFile(file: File): MediaFile | undefined {
  const ext = extension(file.name);
  const type = Object.hasOwn(mediaTypes, ext) ? mediaTypes[ext] : file.type;
  const kind = kindFor(type);
  if (!kind) return;
  if (mediaTypes[ext] === type) return { file, kind };
  // Screenshots may arrive as a nameless blob or an extensionless 'image'.
  const suffix = Object.keys(mediaTypes).find(
    (key) => mediaTypes[key] === type,
  );
  return {
    file: new File([file], (file.name || 'Clipboard image') + '.' + suffix, {
      type,
    }),
    kind,
  };
}
function transferFiles(transfer: DataTransfer) {
  return transfer.files.length
    ? Array.from(transfer.files)
    : Array.from(transfer.items).flatMap((item) => {
        const file = item.kind === 'file' && item.getAsFile();
        return file ? [file] : [];
      });
}
const fileTypes =
  'Use PNG, JPG, WebP, GIF, MP4, WebM, MP3, WAV, OGG, PDF or GLB.';
const textField =
  'input, textarea, select, [contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]';
type Point = Preview['cursor'];

export function useCanvasFiles(
  controller: StudioController,
  enabled: boolean,
  spatial: boolean,
  onInserted: () => void,
  tools?: QuickTools,
) {
  const [crop, setCrop] = useState<Picture>();
  const latest = useRef({ controller, onInserted, tools });
  useLayoutEffect(() => {
    latest.current = { controller, onInserted, tools };
  });
  const [preview, show] = useState<Preview>();
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!enabled || crop) return;
    const abort = new AbortController(),
      events = { signal: abort.signal, capture: true };
    let bound: Document | undefined;
    let pointer: Point | undefined;
    let scroll = 0,
      clear = 0,
      uploading = false;
    const current = () => latest.current.controller;
    const iframe = () =>
      document.querySelector<HTMLIFrameElement>(
        '.nb-studio .nb-frame > iframe',
      );
    function eventPoint(e: MouseEvent): Point {
      const box =
        e.currentTarget === document
          ? undefined
          : iframe()?.getBoundingClientRect();
      return {
        x: e.clientX + (box?.left || 0),
        y: e.clientY + (box?.top || 0),
      };
    }
    function locate(e: PointerEvent) {
      if (
        e.currentTarget === document &&
        !(e.target as Element)?.closest?.('.studio-artboard,.nb-frame')
      )
        return;
      pointer = eventPoint(e);
    }
    function hide() {
      cancelAnimationFrame(scroll);
      clearTimeout(clear);
      if (!uploading) show(undefined);
    }
    function leave(e: DragEvent) {
      // Crossing a child element fires dragleave after the new dragenter.
      if (
        e.relatedTarget &&
        (e.relatedTarget as Node)?.ownerDocument === e.currentTarget
      )
        return;
      cancelAnimationFrame(scroll);
      clearTimeout(clear);
      clear = window.setTimeout(hide, 60);
    }
    function paint(
      cursor: Point,
      kind: NonNullable<ReturnType<typeof kindFor>>,
      label: string,
    ) {
      const target = insertTarget(current(), kind, cursor, () => {
        scroll = requestAnimationFrame(() => paint(cursor, kind, label));
      });
      show(target ? { cursor, label, target } : undefined);
      return target;
    }
    async function replace(
      file: File,
      hit: NonNullable<ReturnType<typeof pictureAt>>,
    ) {
      const c = current();
      uploading = true;
      setSending(true);
      show({ ...hit.preview, label: 'Replacing image' });
      c.media.setUploading(true);
      c.media.setProgress(0);
      c.document.setError('');
      c.document.setNotice('');
      try {
        const result = await uploadMedia(file, c.media.setProgress);
        if (abort.signal.aborted) return;
        if (!result.type.startsWith('image/')) throw Error('Choose an image.');
        const state = current().document;
        if (state.ctx.locked || state.conflict)
          throw Error(
            'The page is locked or has a conflict. Try again after it is resolved.',
          );
        // The initiating controller has edit permission. The live one is
        // disabled by this upload. updatePicture reads the latest layout ref.
        updatePicture(c, latest.current.tools, hit.picture, {
          src: result.url,
        });
        latest.current.onInserted();
      } catch (error) {
        if (!abort.signal.aborted)
          c.document.setError(
            error instanceof Error
              ? error.message
              : 'Could not replace the image.',
          );
      } finally {
        uploading = false;
        c.media.setUploading(false);
        if (!abort.signal.aborted) {
          setSending(false);
          show(undefined);
        }
      }
    }
    async function receive(
      files: File[],
      cursor: Point,
      pasting = false,
      insertOnly = false,
    ) {
      const c = current();
      if (uploading || c.document.disabled) return;
      const valid = files
        .map(mediaFile)
        .filter(
          (v): v is MediaFile =>
            v !== undefined && (!pasting || v.kind === 'image'),
        );
      const skipped = files.length - valid.length;
      if (!valid.length) {
        c.document.setError(fileTypes);
        return;
      }
      if (
        !pasting &&
        !insertOnly &&
        files.length === 1 &&
        valid[0].kind === 'image'
      ) {
        const hit = pictureAt(c, latest.current.tools, cursor);
        if (hit) return replace(valid[0].file, hit);
      }
      const target = insertTarget(c, valid[0].kind, cursor);
      if (!target) {
        c.document.setError('Choose an unlocked area of the canvas.');
        return;
      }
      // Keep the same parent for every file. Stagger subsequent boxes so each
      // one can be selected even when several files have the same dimensions.
      const entries = valid.map(({ file, kind }, i) => {
        const destination = (
          i ? insertTarget(c, kind, cursor) || target : target
        ).destination;
        const box = { ...destination.box! };
        const dx = target.frame.width ? (i * 2400) / target.frame.width : 0;
        box.x = Math.max(0, Math.min(100 - box.freeWidth, box.x + dx));
        box.y += 24 * i;
        return { file, kind, destination: { ...destination, box } };
      });
      uploading = true;
      setSending(true);
      show({ cursor, label: pasting ? 'Pasting image' : 'Uploading', target });
      let pasted = false;
      try {
        const done = await c.media.addMedia(
          entries,
          () => !abort.signal.aborted,
        );
        if (abort.signal.aborted) return;
        if (done) {
          latest.current.onInserted();
          pasted = pasting;
        }
        if (skipped)
          c.document.setNotice('Skipped unsupported files. ' + fileTypes);
      } finally {
        uploading = false;
        if (!abort.signal.aborted) {
          setSending(false);
          if (pasted) {
            show({ cursor, label: 'Image pasted', target });
            clear = window.setTimeout(hide, 550);
          } else show(undefined);
        }
      }
    }
    function drag(e: DragEvent) {
      const data = e.dataTransfer;
      if (
        !data ||
        !data.types.includes('Files') ||
        (e.target as Element)?.closest?.('input[type=file]')
      )
        return;
      // Prevent the browser from navigating away with an unsaved draft.
      e.preventDefault();
      hide();
      if (uploading || current().document.disabled) {
        data.dropEffect = 'none';
        return;
      }
      const cursor = eventPoint(e);
      if (
        e.currentTarget === document &&
        !(e.target as Element)?.closest?.('.studio-stage,.nb-frame')
      ) {
        data.dropEffect = 'none';
        return;
      }
      if (e.type === 'drop') {
        void receive(transferFiles(data), cursor, false, e.altKey);
        return;
      }
      // Native drags expose MIME types before drop, but filenames may be hidden.
      const items = Array.from(data.items).filter((it) => it.kind === 'file');
      const kinds = items
        .map((it) => kindFor(it.type))
        .filter((v) => v !== undefined);
      const kind = kinds[0] || 'image';
      const label =
        items.length > 1
          ? items.length + ' files'
          : kinds.length
            ? kind === 'pdf'
              ? 'PDF'
              : kind === 'model'
                ? '3D model'
                : kind[0].toUpperCase() + kind.slice(1)
            : 'File';
      const hit =
        !e.altKey &&
        kind === 'image' &&
        items.length === 1 &&
        pictureAt(current(), latest.current.tools, cursor);
      if (hit) {
        show(hit.preview);
        data.dropEffect = 'copy';
      } else data.dropEffect = paint(cursor, kind, label) ? 'copy' : 'none';
      // An external drag may end outside the browser without a dragend.
      // Native dragover keeps this timer alive while the pointer is still.
      clear = window.setTimeout(hide, 1400);
    }
    function paste(e: ClipboardEvent) {
      if (
        e.defaultPrevented ||
        !e.clipboardData ||
        (e.target as Element)?.closest?.(textField)
      )
        return;
      const files = transferFiles(e.clipboardData).filter(
        (file) =>
          file.type.startsWith('image/') ||
          kindFor(mediaTypes[extension(file.name)]) === 'image',
      );
      if (!files.length) return;
      e.preventDefault();
      hide();
      const c = current();
      const view = spatial ? c.stage.stageRef.current : iframe();
      if (!view) return;
      const r = view.getBoundingClientRect();
      const inView =
        pointer &&
        pointer.x >= r.left &&
        pointer.x < r.right &&
        pointer.y >= r.top &&
        pointer.y < r.bottom;
      const cursor = (inView && pointer) || {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
      };
      void receive(files, cursor, true);
    }
    function bind(doc: Document) {
      doc.addEventListener('pointermove', locate, events);
      doc.addEventListener('pointerdown', locate, events);
      doc.addEventListener('dragenter', drag, events);
      doc.addEventListener('dragover', drag, events);
      doc.addEventListener('drop', drag, events);
      doc.addEventListener('dragleave', leave, events);
      doc.addEventListener('dragend', hide, events);
      doc.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape') hide();
        },
        events,
      );
      doc.addEventListener('paste', paste, events);
    }
    function bindFrame() {
      const doc = iframe()?.contentDocument;
      if (doc && doc !== bound) {
        bind(doc);
        bound = doc;
      }
    }
    bind(document);
    if (!spatial) {
      bindFrame();
      document.addEventListener(
        'load',
        (e) => {
          if (e.target === iframe()) bindFrame();
        },
        events,
      );
    }
    window.addEventListener('blur', hide, { signal: abort.signal });
    return () => {
      abort.abort();
      uploading = false;
      hide();
      setSending(false);
    };
  }, [enabled, spatial, controller.document.page, crop]);
  function cropImage(img: HTMLImageElement) {
    if (!enabled || controller.document.disabled) return;
    const picture = pictureTarget(controller, tools, img);
    if (!picture || !img.naturalWidth || !img.naturalHeight) {
      controller.document.setError(
        'Choose an unlocked image that has finished loading.',
      );
      return;
    }
    setCrop(picture);
  }
  if (crop)
    return {
      cropImage,
      overlay: (
        <ImageCropEditor
          image={crop.img}
          initial={crop.crop}
          close={() => setCrop(undefined)}
          apply={(value) => {
            setCrop(undefined);
            if (!value && !crop.crop) return;
            try {
              updatePicture(controller, tools, crop, { imageCrop: value });
            } catch (error) {
              controller.document.setError(
                error instanceof Error
                  ? error.message
                  : 'Could not crop this image.',
              );
            }
          }}
        />
      ),
    };
  return {
    cropImage,
    overlay: insertPreview(
      preview && sending
        ? {
            ...preview,
            label: preview.label + ' ' + controller.media.progress + '%',
          }
        : preview,
    ),
  };
}
