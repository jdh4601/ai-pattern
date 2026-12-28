/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { SolutionDrawing } from './SolutionDrawing';
import {
  createCollarMatchPreview,
  createNeckRaisePreview,
  createSampleSession,
} from './test-fixture';

describe('SolutionDrawing', () => {
  it('renders only front close-up in 400x168 and excludes role=other front edges from highlight', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const { container } = render(<SolutionDrawing preview={preview} />);

    const svg = screen.getByRole('img', { name: /해결안 확대 도면/ });
    expect(svg).toHaveAttribute('viewBox', '0 0 400 168');

    // Only front piece is drawn in the neck close-up (not collar or back)
    const outlines = container.querySelectorAll('[data-part="solution-outline"]');
    expect(outlines).toHaveLength(1);

    // Only front-neck is highlighted; e-front-cf (role=other) and collar are NOT highlighted here
    const beforeEdges = container.querySelectorAll('[data-part="preview-before-edge"]');
    const afterEdges = container.querySelectorAll('[data-part="preview-after-edge"]');
    expect(beforeEdges).toHaveLength(1);
    expect(afterEdges).toHaveLength(1);
    expect(beforeEdges[0]).toHaveAttribute('data-edge-id', 'e-front-neck');
    expect(afterEdges[0]).toHaveAttribute('data-edge-id', 'e-front-neck');
    expect(beforeEdges[0]).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    expect(afterEdges[0]).toHaveAttribute('vector-effect', 'non-scaling-stroke');
  });

  it('lays the collar horizontally and displays both original and new lengths for collar-only changes', () => {
    const before = createSampleSession();
    const preview = createCollarMatchPreview(before);
    const { container } = render(<SolutionDrawing preview={preview} />);

    const stage = container.querySelector('[data-part="solution-stage"]');
    expect(stage?.getAttribute('transform')).toContain('rotate(-90)');

    expect(container.querySelectorAll('[data-part="preview-before-edge"]').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-part="preview-after-edge"]').length).toBeGreaterThan(0);
    expect(screen.getByTestId('collar-length-comparison')).toHaveTextContent('44.0');
    expect(screen.getByTestId('collar-length-comparison')).toHaveTextContent('46.2');
  });
});
