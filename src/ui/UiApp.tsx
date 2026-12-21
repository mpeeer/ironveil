import { TooltipProvider } from '@/components/ui/tooltip';
import { HudLayer } from './components/HudLayer';
import { StartScreen } from './components/StartScreen';
import { ControlsPanel, OperationsPanel, SettingsPanel } from './components/Panels';
import { CompleteScreen, FailedScreen, PauseScreen } from './components/ModalScreens';
import { CommandOverlay, InventoryOverlay, MapOverlay } from './components/Overlays';
import { useUiState } from './store';

/** Root React tree mounted into #ui-root. All visibility is driven by the UI store. */
export function UiApp() {
  const ui = useUiState();
  const panel = ui.panel;
  const screen = ui.screen;
  const mapOpen = ui.mapOpen;
  const overlayDim = ui.inventoryOpen || mapOpen;
  const showHud = ui.hudVisible && (screen === 'playing' || screen === 'paused');

  return (
    <TooltipProvider delayDuration={250}>
      {showHud && <HudLayer />}

      {screen === 'start' && panel === null && !overlayDim && <StartScreen />}
      {screen === 'paused' && panel === null && !overlayDim && <PauseScreen />}
      {screen === 'failed' && panel === null && !overlayDim && <FailedScreen />}
      {screen === 'complete' && panel === null && !overlayDim && <CompleteScreen />}

      {panel === 'operations' && <OperationsPanel />}
      {panel === 'settings' && <SettingsPanel />}
      {panel === 'controls' && <ControlsPanel />}

      {ui.inventoryOpen && !mapOpen && <InventoryOverlay />}
      {ui.commandOpen && screen === 'playing' && !overlayDim && <CommandOverlay />}
      <MapOverlay />
    </TooltipProvider>
  );
}
