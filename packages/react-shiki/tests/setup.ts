import '@testing-library/jest-dom/vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { vi } from 'vitest';

const blobWithStream = NodeBlob;

vi.stubGlobal('Blob', blobWithStream);
