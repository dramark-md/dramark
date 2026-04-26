import type { DocumentSnapshot } from '../../../core/protocol.js';
import type { PreviewConfig } from '../../../core/index.js';
import {
  convertAstToRenderBlocks,
  buildColumnarLayout,
  createPreviewHTML,
  generateCSS,
  defaultTheme,
  buildTechCueColorMap,
  createConfigPanelHTML,
  attachConfigPanelListeners,
  settingsGearSvg
} from '../../../core/index.js';

export function createPreviewPanel(
  container: HTMLElement,
  onConfigChange: (config: PreviewConfig) => void
): { update(snapshot: DocumentSnapshot, config: PreviewConfig): void } {
  const styleEl = document.createElement('style');
  document.head.appendChild(styleEl);

  const previewWrapper = document.createElement('div');
  previewWrapper.className = 'dramark-preview-wrapper';
  container.appendChild(previewWrapper);

  const configPanelContainer = document.createElement('div');
  configPanelContainer.className = 'dramark-config-panel-container';
  container.appendChild(configPanelContainer);

  let isConfigOpen = false;

  const instance = {
    update(snapshot: DocumentSnapshot, config: PreviewConfig): void {
      const { viewModel } = snapshot;
      const techColorMap = buildTechCueColorMap(viewModel.config.tech ?? { mics: [] });

      const renderContext = {
        ast: viewModel.tree,
        techConfig: viewModel.config.tech ?? { mics: [] },
        config,
        theme: defaultTheme,
        techColorMap
      };

      const blocks = convertAstToRenderBlocks(renderContext);
      const layout = buildColumnarLayout(blocks, renderContext);
      const html = createPreviewHTML({ layout, config });
      const css = generateCSS(defaultTheme, config);

      styleEl.textContent = css;
      previewWrapper.innerHTML = html;

      const configProps = {
        config,
        onChange: onConfigChange,
        isOpen: isConfigOpen,
        onToggle: () => {
          isConfigOpen = !isConfigOpen;
          instance.update(snapshot, config);
        }
      };

      configPanelContainer.innerHTML = createConfigPanelHTML(configProps, {
        triggerIconHtml: settingsGearSvg,
        keepContentMounted: true
      });
      attachConfigPanelListeners(configPanelContainer, configProps);
    }
  };

  return instance;
}
