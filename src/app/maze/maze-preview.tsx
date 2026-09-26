'use client';

import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { compatibleOpenings, type BuildResult } from '@/lib/maze/build';
import { mazeSvgWithSolution } from '@/lib/maze/settings';
import type { Opening } from '@/lib/maze/types';

export type Endpoint = 'start' | 'finish';
export function MazePreview({ result, showSolution, selection, onSelect, onChoose, startColor, finishColor }: {
  result: BuildResult; showSolution: boolean; selection: Endpoint | null;
  onSelect: (endpoint: Endpoint | null) => void; onChoose: (opening: Opening) => void;
  startColor: string; finishColor: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const openings = result.openings;
  const choices = openings && selection ? openings.candidates.filter(point => compatibleOpenings(point, selection === 'start' ? openings.finish : openings.start, openings.pitch)) : [];
  const markup = mazeSvgWithSolution(result.svg, showSolution);

  useEffect(() => {
    const preview = ref.current;
    const svg = preview?.querySelector('svg');
    if (!svg || !openings) return;
    preview!.querySelector('#opening-choices')?.remove();
    svg.querySelectorAll<SVGGElement>('[data-endpoint]').forEach(mark => {
      mark.setAttribute('tabindex', '0'); mark.setAttribute('role', 'button');
      mark.setAttribute('aria-label', `Move ${mark.dataset.endpoint === 'start' ? 'START' : 'FINISH'}`);
    });
    if (!selection) return;
    const points = openings.candidates.filter(point => compatibleOpenings(point, selection === 'start' ? openings.finish : openings.start, openings.pitch));
    const ns = 'http://www.w3.org/2000/svg';
    const group = document.createElementNS(ns, 'g');
    group.id = 'opening-choices';
    group.setAttribute('aria-label', `Available ${selection.toUpperCase()} positions`);
    const scale = svg.getScreenCTM()?.a || 1;
    const radius = Math.max(openings.pitch * .15, 5 / scale);
    points.forEach((point, index) => {
      const button = document.createElementNS(ns, 'g');
      button.dataset.openingIndex = String(index);
      button.setAttribute('role', 'button'); button.setAttribute('tabindex', index === 0 ? '0' : '-1');
      button.setAttribute('aria-label', `${selection.toUpperCase()} position ${index + 1}`);
      for (const hit of [true, false]) {
        const circle = document.createElementNS(ns, 'circle');
        circle.setAttribute('cx', String(point.exitX)); circle.setAttribute('cy', String(point.exitY));
        circle.setAttribute('r', String(hit ? Math.max(radius * 1.7, 11 / scale) : radius));
        circle.setAttribute('fill', hit ? 'transparent' : selection === 'start' ? startColor : finishColor);
        if (!hit) { circle.setAttribute('class', 'opening-dot'); circle.setAttribute('stroke', 'white'); circle.setAttribute('stroke-width', String(radius * .35)); }
        button.appendChild(circle);
      }
      group.appendChild(button);
    });
    svg.appendChild(group);
    group.querySelector<SVGGElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    return () => group.remove();
  }, [markup, openings, selection, startColor, finishColor]);

  function click(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const point = target.closest<SVGGElement>('[data-opening-index]');
    if (point) { const opening = choices[Number(point.dataset.openingIndex)]; if (opening) onChoose(opening); return; }
    const endpoint = target.closest<SVGGElement>('[data-endpoint]');
    if (endpoint) { onSelect(endpoint.dataset.endpoint as Endpoint); return; }
    const matrix = ref.current?.querySelector('svg')?.getScreenCTM();
    if (!selection || !openings || !matrix || !choices.length) return;
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const closest = choices.reduce((a, b) => Math.hypot(a.exitX - position.x, a.exitY - position.y) < Math.hypot(b.exitX - position.x, b.exitY - position.y) ? a : b);
    if (Math.hypot(closest.exitX - position.x, closest.exitY - position.y) <= openings.pitch * .7) onChoose(closest);
  }
  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); onSelect(null); return; }
    const target = (event.target as Element).closest<SVGGElement>('[data-opening-index]');
    if (!target) {
      const endpoint = (event.target as Element).closest<SVGGElement>('[data-endpoint]');
      if (endpoint && ['Enter', ' '].includes(event.key)) { event.preventDefault(); onSelect(endpoint.dataset.endpoint as Endpoint); }
      return;
    }
    const index = Number(target.dataset.openingIndex);
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); if (choices[index]) onChoose(choices[index]); }
    if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const buttons = [...ref.current!.querySelectorAll<SVGGElement>('[data-opening-index]')];
      const next = (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
      target.setAttribute('tabindex', '-1'); buttons[next].setAttribute('tabindex', '0'); buttons[next].focus();
    }
  }
  return <div ref={ref} id="maze-preview" className={`maze-preview ${selection ? 'choosing-opening' : ''}`} onClick={click} onKeyDown={keydown} dangerouslySetInnerHTML={{ __html: markup }} />;
}
