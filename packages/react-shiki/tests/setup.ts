import '@testing-library/jest-dom/vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { vi } from 'vitest';

vi.stubGlobal('Blob', NodeBlob);
