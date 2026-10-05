import type { IsletClient } from '../client';
import { useIslandController } from '../controller';
import { isDesktop } from '../desktop';
import { MascotDefs } from '../mascot/Mascot';
import { Confetti } from './Confetti';
import { DemoControls } from './DemoControls';
import { Island } from './Island';

export function App({ client }: { client: IsletClient }) {
  const c = useIslandController(client);
  return (
    <>
      <MascotDefs />
      {!isDesktop && <Backdrop />}
      <div class="stage">
        <Island c={c} client={client} />
        <Confetti burst={c.burst} />
      </div>
      {!isDesktop && client.canSimulate && <DemoControls client={client} c={c} />}
    </>
  );
}

/** A stand-in desktop so the island has something to sit on when viewed in a browser. */
function Backdrop() {
  return (
    <div class="backdrop" aria-hidden="true">
      <div class="menubar">
        <span>File</span>
        <span>Edit</span>
        <span>View</span>
        <span>Window</span>
        <span>Help</span>
        <em />
      </div>
    </div>
  );
}
