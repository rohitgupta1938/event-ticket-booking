import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import MainLayout from '../layouts/MainLayout.jsx';

describe('MainLayout', () => {
  it('renders Navbar, main content, and Footer', () => {
    render(
      <MemoryRouter>
        <MainLayout>
          <p>Sample Child Content</p>
        </MainLayout>
      </MemoryRouter>
    );

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByText('Sample Child Content')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      /event ticket booking system/i
    );
  });
});
