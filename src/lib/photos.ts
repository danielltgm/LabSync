import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** Longest side of stored room photos. ~1024 px JPEG at 0.6 ≈ 100–200 kB, well under Firestore's 1 MB doc limit. */
const MAX_SIDE = 1024;

/**
 * Picks a room photo and returns it as a compact JPEG data URI. The server stores each photo as its
 * own Firestore document (labPhotos/{id}), so it must be small and self-contained.
 */
export function pickRoomPhoto(source: 'library' | 'camera'): Promise<string | null> {
  return pickPhoto(source, { aspect: [4, 3], maxSide: MAX_SIDE, compress: 0.6 });
}

/** Class cover: wide crop, smaller (it is shown faded behind the class colour). */
export function pickCoverPhoto(source: 'library' | 'camera'): Promise<string | null> {
  return pickPhoto(source, { aspect: [16, 9], maxSide: 960, compress: 0.55 });
}

async function pickPhoto(source: 'library' | 'camera', opts: { aspect: [number, number]; maxSide: number; compress: number }): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('CAMERA_DENIED');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: opts.aspect, quality: 1 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets?.[0];
  if (!asset) return null;

  const landscape = (asset.width ?? 0) >= (asset.height ?? 0);
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width ?? 0, asset.height ?? 0) > opts.maxSide) context.resize(landscape ? { width: opts.maxSide } : { height: opts.maxSide });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: opts.compress, base64: true });
  if (!saved.base64) throw new Error('PHOTO_FAILED');
  return `data:image/jpeg;base64,${saved.base64}`;
}
