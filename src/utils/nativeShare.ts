import { registerPlugin } from '@capacitor/core';

interface ReceiptShareNativePlugin {
  saveReceiptPng(options: {
    imageBase64: string;
    fileName?: string;
  }): Promise<{
    saved: boolean;
    fileName: string;
    location: string;
  }>;
  shareReceiptPng(options: {
    imageBase64: string;
    fileName?: string;
    title?: string;
  }): Promise<{
    shared: boolean;
  }>;
}

const NativeReceiptPlugin = registerPlugin<ReceiptShareNativePlugin>('ReceiptOcr');

export async function saveReceiptPngNative(imageBase64: string, fileName: string) {
  return NativeReceiptPlugin.saveReceiptPng({ imageBase64, fileName });
}

export async function shareReceiptPngNative(
  imageBase64: string,
  fileName: string,
  title: string
) {
  return NativeReceiptPlugin.shareReceiptPng({ imageBase64, fileName, title });
}
