import type { MascotStage, Mood } from '@islet/core';
import { Mascot, MascotDefs } from './mascot/Mascot';

const MOODS: Mood[] = ['idle', 'thinking', 'chatty', 'celebrating', 'alert', 'sleeping'];
const STAGES: MascotStage[] = [1, 2, 3, 4];
const STAGE_NAMES = ['Sprout', 'Scout', 'Hero', 'Legend'];

export function Gallery() {
  const back = location.search ? location.pathname : '#';
  return (
    <div class="gallery">
      <MascotDefs />
      <a class="gallery-back" href={back}>
        Back to the demo
      </a>
      <h1>Mascot states</h1>
      <p>Six moods across four evolution stages. Stages unlock with level: Scout at 3, Hero at 5, Legend at 8.</p>
      <div class="gallery-grid" style={{ '--cols': STAGES.length }}>
        <div />
        {STAGES.map((s) => (
          <div key={s} class="gallery-head">
            Stage {s} · {STAGE_NAMES[s - 1]}
          </div>
        ))}
        {MOODS.map((mood) => (
          <>
            <div key={`${mood}-l`} class="gallery-label">{mood}</div>
            {STAGES.map((stage) => (
              <div key={`${mood}-${stage}`} class="gallery-cell">
                <Mascot mood={mood} stage={stage} size={92} />
              </div>
            ))}
          </>
        ))}
      </div>
      <h2>At pill size</h2>
      <div class="gallery-row">
        {MOODS.map((mood) => (
          <div key={mood} class="gallery-mini">
            <Mascot mood={mood} stage={2} size={28} />
            <span>{mood}</span>
          </div>
        ))}
      </div>
      <h2>Professional mode</h2>
      <div class="gallery-row">
        {MOODS.map((mood) => (
          <div key={mood} class="gallery-mini">
            <Mascot mood={mood} stage={2} size={56} calm />
            <span>{mood}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
