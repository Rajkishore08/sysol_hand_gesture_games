/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import VRStage, { VRInfo } from './VRStage';
import { ReactorRescue } from './reactorRescue';

const INFO: VRInfo = {
  gameId: 'reactorrescue',
  title: 'Reactor Rescue',
  tagline: 'Plug glowing cells into matching ports and keep the core cool for 100 seconds.',
  icon: '⚛️',
  accent: '#34d399',
  controls: [
    { icon: '✊', label: 'Trigger or pinch to grab a cell' },
    { icon: '🔌', label: 'Match its colour and shape' },
    { icon: '🔥', label: 'Empty ports heat the core' },
    { icon: '💣', label: 'Throw spiky red cells far away' }
  ],
  preview: 'Drag cells onto the port with the same colour and shape · flick red ones away',
  create: () => new ReactorRescue()
};

const ReactorRescueVR: React.FC<{ onExitToPortal?: () => void }> = (p) => <VRStage info={INFO} {...p} />;
export default ReactorRescueVR;
