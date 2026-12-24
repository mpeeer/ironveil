import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { uiActions } from '../store';

export function StartScreen() {
  return (
    <section className="screen screen-start" aria-label="Main menu">
      <div className="start-hero">
        <div className="start-kicker">
          <span className="diamond" />
          TASK FORCE 7 // DUSKWATCH VALLEY
        </div>
        <h1 className="start-title">
          IRON<span>VEIL</span>
        </h1>
        <p className="start-lede">A zero-HUD tactical sandbox in Duskwatch Valley. Just you, your rifle and the valley.</p>

        <div className="start-actions">
          <Button size="lg" className="menu-btn menu-btn-primary start-play" onClick={() => uiActions.deploy()}>
            <Play data-icon="inline-start" />
            <span>PLAY</span>
          </Button>
        </div>

        <p className="start-fine">ESC pauses the game: objectives, controls, settings and map.</p>
      </div>

      <footer className="start-footer">
        <span>IRONVEIL // TF-7</span>
        <span>BUILD 0.7</span>
      </footer>
    </section>
  );
}
