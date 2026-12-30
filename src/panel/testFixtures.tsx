import { render } from '@testing-library/react';

import type { AttachmentInfo } from '../shared/ai';
import type { PanelProps } from '../shared/ui';
import { Panel } from './Panel';

export const photo: AttachmentInfo = {
  id: 'photo', name: '착용 사진', kind: 'image', bytes: 1200, thumbnail: 'data:image/png;base64,AAAA',
};
export const drawing: AttachmentInfo = { id: 'dxf', name: 'SAMPLE.dxf', kind: 'dxf', bytes: 900 };

export function panelProps(overrides: Partial<PanelProps> = {}): PanelProps {
  return {
    title: '새 대화',
    view: { step: 'compose', selected: [], related: [] },
    past: [],
    draft: { text: '', attachments: [], selectionCount: 0 },
    focusRequest: 0,
    error: null,
    history: [],
    renderDrawing: () => <div>확대 그림</div>,
    onDraftTextChange: jest.fn(),
    onRemoveSelection: jest.fn(),
    onAttach: jest.fn(),
    onDropFiles: jest.fn(),
    onRemoveAttachment: jest.fn(),
    onSend: jest.fn(),
    onCancel: jest.fn(),
    onOpenSettings: jest.fn(),
    onChooseSymptom: jest.fn(),
    onAnswerSymptom: jest.fn(),
    onSolutionIndexChange: jest.fn(),
    isComparingSolutions: false,
    onCompareSolutions: jest.fn(),
    onApply: jest.fn(),
    onBack: jest.fn(),
    onNewConversation: jest.fn(),
    onOpenConversation: jest.fn(),
    onCollapse: jest.fn(),
    onWidthChange: jest.fn(),
    ...overrides,
  };
}

export function renderPanel(overrides: Partial<PanelProps> = {}) {
  const props = panelProps(overrides);
  const view = render(<Panel {...props} />);
  const update = (next: Partial<PanelProps>) => view.rerender(<Panel {...props} {...next} />);
  return { ...view, props, update };
}
