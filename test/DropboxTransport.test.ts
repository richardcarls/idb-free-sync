import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DropboxTransport } from '../src/DropboxTransport';
import {
  expectSyncFileInfo,
  expectTransportIdentity,
} from './support/transportContract';

const { client } = vi.hoisted(() => ({
  client: {
    filesListFolder: vi.fn(),
    filesListFolderContinue: vi.fn(),
    filesDownload: vi.fn(),
    filesUpload: vi.fn(),
    filesDeleteV2: vi.fn(),
  },
}));

vi.mock('../src/internal/dropboxAdapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/internal/dropboxAdapter')>()),
  createDropboxClient: vi.fn(() => client),
}));

const file = {
  '.tag': 'file',
  id: 'id:a',
  name: 'a.json',
  client_modified: '2026-01-02T00:00:00Z',
  size: 12,
};

function tokenProvider() {
  return Promise.resolve('token');
}

beforeEach(() => {
  vi.clearAllMocks();
  client.filesDeleteV2.mockResolvedValue({});
});

describe('DropboxTransport', () => {
  it('reports its provider identity and scopes', () => {
    expectTransportIdentity(new DropboxTransport(tokenProvider), 'dropbox');
  });

  it('calls the token provider before each API operation', async () => {
    client.filesListFolder.mockResolvedValue({ result: { entries: [] } });

    let calls = 0;
    const transport = new DropboxTransport(() => {
      calls += 1;

      return Promise.resolve('token');
    });

    await transport.list('notes');
    await transport.list('notes');

    expect(calls).toBe(2);
  });

  it('propagates token-provider failures from optional reads and deletes', async () => {
    const error = new Error('token refresh failed');
    const transport = new DropboxTransport(() => Promise.reject(error));

    await expect(transport.get('notes', 'a.json')).rejects.toBe(error);
    await expect(transport.getBlob('notes', 'img.jpg')).rejects.toBe(error);
    await expect(transport.listBlobs('notes')).rejects.toBe(error);
    await expect(transport.deleteBlob('notes', 'img.jpg')).rejects.toBe(error);
  });

  it('lists only files, handles a missing folder, and rethrows other errors', async () => {
    client.filesListFolder.mockResolvedValueOnce({
      result: { entries: [file, { '.tag': 'folder', name: 'folder' }] },
    });

    const transport = new DropboxTransport(tokenProvider);

    expect(await transport.list('notes')).toEqual([
      expect.objectContaining({ id: 'id:a', syncKey: 'a.json', size: 12 }),
    ]);

    client.filesListFolder.mockRejectedValueOnce({ status: 409 });
    expect(await transport.list('missing')).toEqual([]);

    const networkError = new Error('network failure');

    client.filesListFolder.mockRejectedValueOnce(networkError);
    await expect(transport.list('notes')).rejects.toBe(networkError);
  });

  it.each(['list', 'listBlobs'] as const)(
    '%s follows every page of a folder',
    async (method) => {
      const entry = (name: string) => ({ '.tag': 'file', id: name, name });

      client.filesListFolder.mockResolvedValueOnce({
        result: { entries: [entry('a.json')], has_more: true, cursor: 'next' },
      });

      client.filesListFolderContinue.mockResolvedValueOnce({
        result: { entries: [entry('b.json')], has_more: false, cursor: 'end' },
      });

      const files = await new DropboxTransport(() => Promise.resolve('token'))[
        method
      ]('notes');

      expect(files.map((file) => file.syncKey)).toEqual(['a.json', 'b.json']);

      expect(client.filesListFolderContinue).toHaveBeenCalledWith({
        cursor: 'next',
      });
    },
  );

  it('downloads JSON and treats download failures as missing', async () => {
    client.filesDownload.mockResolvedValueOnce({
      result: { ...file, fileBlob: new Blob(['{"id":"a"}']) },
    });

    const transport = new DropboxTransport(tokenProvider);

    expect(await transport.get('notes', 'a.json')).toEqual({ id: 'a' });

    client.filesDownload.mockRejectedValueOnce(new Error('missing'));
    expect(await transport.get('notes', 'missing.json')).toBeUndefined();

    // Download succeeds but the SDK omits fileBlob (e.g. metadata-only response)
    client.filesDownload.mockResolvedValueOnce({ result: { ...file } });
    expect(await transport.get('notes', 'no-blob.json')).toBeUndefined();
  });

  it('uploads JSON and maps metadata', async () => {
    client.filesUpload.mockResolvedValue({ result: file });

    const result = await new DropboxTransport(tokenProvider).put(
      'notes',
      'a.json',
      {
        id: 'a',
      },
    );

    expect(result).toMatchObject({ id: 'id:a', syncKey: 'a.json', size: 12 });
    expectSyncFileInfo(result, 'a.json');

    expect(client.filesUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/notes/a.json',
        mode: { '.tag': 'overwrite' },
        contents: expect.any(Blob),
      }),
    );
  });

  it('soft deletes, hard deletes, deletes stores, and counts', async () => {
    client.filesDownload.mockResolvedValue({
      result: { ...file, fileBlob: new Blob(['{"id":"a"}']) },
    });

    client.filesUpload.mockResolvedValue({ result: file });
    client.filesListFolder.mockResolvedValue({ result: { entries: [file] } });

    const transport = new DropboxTransport(tokenProvider);

    await transport.delete('notes', 'a.json', true);
    await transport.delete('notes', 'a.json');
    await transport.deleteAll('notes', true);
    await transport.deleteAll('notes');

    expect(client.filesUpload).toHaveBeenCalledWith(
      expect.objectContaining({ contents: expect.any(Blob) }),
    );

    expect(client.filesDeleteV2).toHaveBeenCalledWith({
      path: '/notes/a.json',
    });

    expect(client.filesDeleteV2).toHaveBeenCalledWith({
      path: '/notes',
    });

    expect(await transport.count('notes')).toBe(1);
  });

  it('deleteAll ignores a missing store and reports other conflicts', async () => {
    const transport = new DropboxTransport(tokenProvider);
    const refused = {
      status: 409,
      error: { error_summary: 'path_write/no_write_permission/..' },
    };

    client.filesDeleteV2.mockRejectedValueOnce({
      status: 409,
      error: { error_summary: 'path_lookup/not_found/..' },
    });

    await expect(transport.deleteAll('notes')).resolves.toBeUndefined();

    client.filesDeleteV2.mockRejectedValueOnce(refused);

    await expect(transport.deleteAll('notes')).rejects.toBe(refused);
  });

  it('putBlob uploads to the blobs folder and maps metadata', async () => {
    const blobFile = { ...file, name: 'img.jpg' };

    client.filesUpload.mockResolvedValue({ result: blobFile });

    const transport = new DropboxTransport(tokenProvider);
    const blob = new Blob(['img'], { type: 'image/jpeg' });

    const result = await transport.putBlob('notes', 'img.jpg', blob);

    expect(client.filesUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/notes-blobs/img.jpg',
        mode: { '.tag': 'overwrite' },
        contents: blob,
      }),
    );

    expect(result).toMatchObject({ syncKey: 'img.jpg' });
  });

  it('getBlob returns the fileBlob and undefined on failure', async () => {
    const blob = new Blob(['img'], { type: 'image/jpeg' });

    client.filesDownload.mockResolvedValueOnce({
      result: { ...file, fileBlob: blob },
    });

    const transport = new DropboxTransport(tokenProvider);

    expect(await transport.getBlob('notes', 'img.jpg')).toBe(blob);

    client.filesDownload.mockRejectedValueOnce(new Error('missing'));
    expect(await transport.getBlob('notes', 'missing.jpg')).toBeUndefined();
  });

  it('listBlobs lists the blobs folder and treats failures as empty', async () => {
    const blobFile = { ...file, name: 'img.jpg' };

    client.filesListFolder.mockResolvedValueOnce({
      result: { entries: [blobFile] },
    });

    const transport = new DropboxTransport(tokenProvider);

    const result = await transport.listBlobs('notes');

    expect(result).toEqual([expect.objectContaining({ syncKey: 'img.jpg' })]);

    client.filesListFolder.mockRejectedValueOnce(new Error('missing'));
    expect(await transport.listBlobs('empty')).toEqual([]);
  });

  it('deleteBlob deletes from the blobs folder and tolerates failures', async () => {
    const transport = new DropboxTransport(tokenProvider);

    await expect(
      transport.deleteBlob('notes', 'img.jpg'),
    ).resolves.toBeUndefined();

    expect(client.filesDeleteV2).toHaveBeenCalledWith({
      path: '/notes-blobs/img.jpg',
    });

    client.filesDeleteV2.mockRejectedValueOnce(new Error('missing'));

    await expect(
      transport.deleteBlob('notes', 'missing.jpg'),
    ).resolves.toBeUndefined();
  });
});
