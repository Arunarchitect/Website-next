/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */
import type { Vec3 } from './walkSession';

export function flyHeading(look: Vec3, up?: Vec3): { x: number; z: number } {
  const horiz = Math.hypot(look.x, look.z);
  if (horiz > 1e-9 * Math.hypot(look.x, look.y, look.z)) return { x: look.x / horiz, z: look.z / horiz };
  const uh = up ? Math.hypot(up.x, up.z) : 0;
  if (up && uh > 1e-6) {
    const sign = look.y <= 0 ? 1 : -1;
    return { x: (sign * up.x) / uh, z: (sign * up.z) / uh };
  }
  return { x: 0, z: -1 };
}
