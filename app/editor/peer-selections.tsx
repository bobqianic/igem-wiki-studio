'use client';
import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { LivePeer } from '../live-sync';

/** Teammates' current selections, drawn in canvas coordinates so they scroll with the page. */
export function PeerSelections({
  peers,
  artboard,
  revision,
  zoom,
  viewport,
}: {
  peers: LivePeer[];
  artboard: RefObject<HTMLDivElement | null>;
  revision: unknown;
  zoom: number;
  viewport: number;
}) {
  const [boxes, setBoxes] = useState<
    {
      peer: LivePeer;
      left: number;
      top: number;
      width: number;
      height: number;
    }[]
  >([]);
  useLayoutEffect(() => {
    const board = artboard.current;
    if (!board) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const space = board.parentElement!.getBoundingClientRect();
      setBoxes(
        peers.flatMap((peer) => {
          if (!peer.selection) return [];
          let element: Element | null = null;
          try {
            element = board.querySelector(peer.selection.selector);
          } catch {}
          element ||= board.querySelector(
            `[data-layer-id="${CSS.escape(peer.selection.layerId)}"]`,
          );
          const box = element?.getBoundingClientRect();
          return box && box.width && box.height
            ? [
                {
                  peer,
                  left: box.left - space.left,
                  top: box.top - space.top,
                  width: box.width,
                  height: box.height,
                },
              ]
            : [];
        }),
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(board);
    schedule();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [peers, artboard, revision, zoom, viewport]);
  return (
    <div className="studio-peer-layer" aria-hidden="true">
      {boxes.map(({ peer, ...box }) => (
        <div
          key={peer.id}
          className="studio-peer-selection"
          style={{ ...box, '--peer': peer.color } as CSSProperties}
        >
          <span>
            {peer.name}
            {peer.selection?.label ? ' · ' + peer.selection.label : ''}
          </span>
        </div>
      ))}
    </div>
  );
}
