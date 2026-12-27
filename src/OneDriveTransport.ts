import { type SyncFileInfo } from './SyncTransport';
import { type BlobSyncTransport } from './BlobSyncTransport';
import { type TokenProvider } from './TokenProvider';
import { request } from './internal/request';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

type GraphDriveItem = {
  id: string;
  name: string;
  lastModifiedDateTime: string;
  createdDateTime: string;
  size: number;
  file?: object;
};

type GraphDriveItemPage = {
  value?: GraphDriveItem[];
  '@odata.nextLink'?: string;
};

/**
 * Syncs to the OneDrive application folder via Microsoft Graph.
 *
 * Uploads address files by path, and OneDrive creates the missing store
 * folder. Graph rejects creating a folder through the `approot` alias.
 */
export class OneDriveTransport implements BlobSyncTransport {
  readonly provider = 'onedrive';
  readonly scopes = ['Files.ReadWrite.AppFolder'];

  /**
   * Creates a OneDrive transport.
   *
   * @param tokenProvider - returns a current Microsoft Graph access token
   */
  constructor(private readonly tokenProvider: TokenProvider) {}

  async list(storeName: string): Promise<SyncFileInfo[]> {
    return this.listFiles(storeName, 'list');
  }

  async get<T>(storeName: string, syncKey: string): Promise<T | undefined> {
    const token = await this.tokenProvider();
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${storeName}/${syncKey}:/content`;
    const response = await request(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (response.status === 404) {
      return undefined;
    }

    if (!response.ok) {
      throw new Error(`OneDrive get failed: ${response.status}`);
    }

    return (await response.json()) as T;
  }

  async put<T>(
    storeName: string,
    syncKey: string,
    value: T,
  ): Promise<SyncFileInfo> {
    const token = await this.tokenProvider();
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${storeName}/${syncKey}:/content`;
    const response = await request(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(value),
    });

    if (!response.ok) {
      throw new Error(`OneDrive put failed: ${response.status}`);
    }

    const item = (await response.json()) as GraphDriveItem;

    return {
      id: item.id,
      syncKey: item.name,
      modified: new Date(item.lastModifiedDateTime),
      created: new Date(item.createdDateTime),
      size: item.size,
    };
  }

  async delete(
    storeName: string,
    syncKey: string,
    soft?: boolean,
  ): Promise<void> {
    if (soft) {
      const value = await this.get(storeName, syncKey);

      if (value && typeof value === 'object') {
        await this.put(storeName, syncKey, { ...value, deleted: true });
      }

      return;
    }

    const token = await this.tokenProvider();
    const fileId = await this.getFileId(storeName, syncKey, token);

    if (!fileId) {
      return;
    }

    const url = `${GRAPH_BASE}/me/drive/items/${fileId}`;

    await request(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async deleteAll(storeName: string, soft?: boolean): Promise<void> {
    if (soft) {
      const files = await this.list(storeName);

      await Promise.allSettled(
        files.map((f) => this.delete(storeName, f.syncKey, true)),
      );

      return;
    }

    const token = await this.tokenProvider();
    const dirId = await this.getDirectoryId(storeName, token);

    if (!dirId) {
      return;
    }

    const response = await request(`${GRAPH_BASE}/me/drive/items/${dirId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok && response.status !== 404) {
      throw new Error(`OneDrive deleteAll failed: ${response.status}`);
    }
  }

  async count(storeName: string): Promise<number> {
    return (await this.list(storeName)).length;
  }

  async putBlob(
    storeName: string,
    blobKey: string,
    blob: Blob,
    contentType = 'application/octet-stream',
  ): Promise<SyncFileInfo> {
    const token = await this.tokenProvider();
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${storeName}-blobs/${blobKey}:/content`;
    const response = await request(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
      },
      body: blob,
    });

    if (!response.ok) {
      throw new Error(`OneDrive putBlob failed: ${response.status}`);
    }

    const item = (await response.json()) as GraphDriveItem;

    return {
      id: item.id,
      syncKey: item.name,
      modified: new Date(item.lastModifiedDateTime),
      created: new Date(item.createdDateTime),
      size: item.size,
    };
  }

  async getBlob(storeName: string, blobKey: string): Promise<Blob | undefined> {
    const token = await this.tokenProvider();
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${storeName}-blobs/${blobKey}:/content`;
    const response = await request(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (response.status === 404) {
      return undefined;
    }

    if (!response.ok) {
      throw new Error(`OneDrive getBlob failed: ${response.status}`);
    }

    return response.blob();
  }

  async listBlobs(storeName: string): Promise<SyncFileInfo[]> {
    return this.listFiles(`${storeName}-blobs`, 'listBlobs');
  }

  async deleteBlob(storeName: string, blobKey: string): Promise<void> {
    const token = await this.tokenProvider();
    const fileId = await this.getFileId(`${storeName}-blobs`, blobKey, token);

    if (!fileId) {
      return;
    }

    await request(`${GRAPH_BASE}/me/drive/items/${fileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  private async listFiles(
    folder: string,
    operation: string,
  ): Promise<SyncFileInfo[]> {
    const token = await this.tokenProvider();
    const items: GraphDriveItem[] = [];
    let url: string | undefined =
      `${GRAPH_BASE}/me/drive/special/approot:/${folder}:/children?$select=id,name,lastModifiedDateTime,createdDateTime,size,file`;

    while (url) {
      const response = await request(url, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.status === 404) {
        return [];
      }

      if (!response.ok) {
        throw new Error(`OneDrive ${operation} failed: ${response.status}`);
      }

      const page = (await response.json()) as GraphDriveItemPage;

      items.push(...(page.value ?? []));
      url = page['@odata.nextLink'];
    }

    return items
      .filter((item) => item.file)
      .map((item) => ({
        id: item.id,
        syncKey: item.name,
        modified: new Date(item.lastModifiedDateTime),
        created: new Date(item.createdDateTime),
        size: item.size,
      }));
  }

  private async getFileId(
    storeName: string,
    syncKey: string,
    token: string,
  ): Promise<string | null> {
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${storeName}/${syncKey}?$select=id`;
    const response = await request(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) {
      return null;
    }

    const item = (await response.json()) as { id: string };

    return item.id ?? null;
  }

  private async getDirectoryId(
    name: string,
    token: string,
  ): Promise<string | null> {
    const url = `${GRAPH_BASE}/me/drive/special/approot:/${name}?$select=id`;
    const response = await request(url, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`OneDrive deleteAll failed: ${response.status}`);
    }

    const item = (await response.json()) as { id: string };

    return item.id ?? null;
  }
}
