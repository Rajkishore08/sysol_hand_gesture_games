/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import VRStage, { VRInfo } from './VRStage';
import { SkyArcher } from './skyArcher';

const INFO: VRInfo = {
  gameId: 'skyarcher',
  title: 'Sky Archer',
  tagline: 'Draw your light bow and shatter as many sky crystals as you can in 90 seconds.',
  icon: '🏹',
  accent: '#67e8f9',
  controls: [
    { icon: '🏹', label: 'One hand holds the bow' },
    { icon: '👌', label: 'Trigger or pinch grabs the string' },
    { icon: '↔️', label: 'Pull back, aim, let go' },
    { icon: '💜', label: 'Purple crystals chain-explode' }
  ],
  preview: 'Move to aim · press and hold to draw · let go to shoot',
  create: () => new SkyArcher()
};

const SkyArcherVR: React.FC<{ onExitToPortal?: () => void }> = (p) => <VRStage info={INFO} {...p} />;
export default SkyArcherVR;
