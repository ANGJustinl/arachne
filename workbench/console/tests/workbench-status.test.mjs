import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extraObjectCount,selectionText} from '../public/workbench-status.mjs';

const camera={projection:'perspective',eye:[1,2,3],target:[0,0,0],up:[0,1,0],fov:38,orthoHeight:10};
test('status totals count the active bookmark only once and include custom lights',()=>{
  const paint={renderCamera:camera,renderBookmarks:[{camera:structuredClone(camera)}],
    renderLighting:{preset:'custom',lights:[{},{}]}};
  assert.equal(extraObjectCount(paint),3);
  paint.renderCamera={...camera,eye:[3,2,1]};
  assert.equal(extraObjectCount(paint),4);
  paint.renderLighting.preset='studio';
  assert.equal(extraObjectCount(paint),2);
  assert.equal(extraObjectCount(undefined),0);
});

test('status follows object, light and edit selection and clears on unload',()=>{
  const scene={mode:'object',sceneItems:[{},{}],selectedIds:[1]};
  assert.equal(selectionText(scene,1,null),'物体 1 / 3');
  scene.selectedIds=[];
  assert.equal(selectionText(scene,1,{kind:'light'}),'物体 1 / 3');
  assert.equal(selectionText({...scene,mode:'edit',element:'face',elementCount:4},1,null),'面 已选 4');
  assert.equal(selectionText(null,1,null),'');
});
