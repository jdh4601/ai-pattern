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
  it('renders a 400x168 close-up of changed neck edges with faint original and highlighted new edges', () => {
    const before = createSampleSession();
    const preview = createNeckRaisePreview(before);
    const { container } = render(<SolutionDrawing preview={preview} />);

    const svg = screen.getByRole('img', { name: /해결안 확대 도면/ });
    expect(svg).toHaveAttribute('viewBox', '0 0 400 168');

    const beforeEdges = container.querySelectorAll('[data-part="preview-before-edge"]');
    const afterEdges = container.querySelectorAll('[data-part="preview-after-edge"]');
    expect(beforeEdges.length).toBeGreaterThan(0);
    expect(afterEdges.length).toBeGreaterThan(0);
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
