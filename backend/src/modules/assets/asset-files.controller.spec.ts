import { NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import { PassThrough, Readable } from 'node:stream';
import { AssetFilesController } from './asset-files.controller';

describe('Private asset downloads', () => {
  function setup() {
    const assets = { findOneBy: jest.fn() };
    const fixed = { findOneBy: jest.fn() };
    const minio = { proxyDownloads: true, openStream: jest.fn() };
    const controller = new AssetFilesController(assets as any, fixed as any, minio as any);
    const stream = Object.assign(new PassThrough(), { set: jest.fn() });
    const res = stream as unknown as Response;
    return { controller, assets, fixed, minio, res, stream };
  }

  it('never queries for an omitted key or when proxying is disabled', async () => {
    const { controller, assets, minio, res } = setup();
    await expect(controller.libraryFile(undefined as any, res)).rejects.toThrow(NotFoundException);
    minio.proxyDownloads = false;
    await expect(controller.libraryFile('text/a.txt', res)).rejects.toThrow(NotFoundException);
    expect(assets.findOneBy).not.toHaveBeenCalled();
    expect(minio.openStream).not.toHaveBeenCalled();
  });

  it('does not expose arbitrary storage paths or inactive fixed assets', async () => {
    const { controller, fixed, minio, res } = setup();
    await expect(controller.fixedFile('fixed-assets/scene/a.png', res)).rejects.toThrow(NotFoundException);
    expect(fixed.findOneBy).toHaveBeenCalledWith({ storagePath: 'fixed-assets/scene/a.png', isActive: true });
    expect(minio.openStream).not.toHaveBeenCalled();
  });

  it('streams private content with its safe media type', async () => {
    const { controller, assets, minio, res, stream } = setup();
    assets.findOneBy.mockResolvedValue({ storagePath: 'text/a.txt', mimeType: 'text/plain' });
    minio.openStream.mockResolvedValue(Readable.from([Buffer.from('original')]));
    await controller.libraryFile('text/a.txt', res);
    expect(stream.read().toString()).toBe('original');
    expect(stream.set).toHaveBeenCalledWith(expect.objectContaining({
      'Content-Type': 'text/plain', 'Cache-Control': 'private, no-store',
    }));
  });

  it('does not display untrusted markup inline', async () => {
    const { controller, fixed, minio, res, stream } = setup();
    fixed.findOneBy.mockResolvedValue({ storagePath: 'fixed-assets/scene/a.svg', mimeType: 'image/svg+xml' });
    minio.openStream.mockResolvedValue(Readable.from(['svg']));
    await controller.fixedFile('fixed-assets/scene/a.svg', res);
    expect(stream.set).toHaveBeenCalledWith(expect.objectContaining({
      'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment',
    }));
  });

  it('reports a missing object as not found', async () => {
    const { controller, assets, minio, res } = setup();
    assets.findOneBy.mockResolvedValue({ storagePath: 'text/a.txt', mimeType: 'text/plain' });
    minio.openStream.mockRejectedValue({ code: 'NoSuchKey' });
    await expect(controller.libraryFile('text/a.txt', res)).rejects.toThrow(NotFoundException);
  });
});
