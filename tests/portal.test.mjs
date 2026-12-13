import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROUTES} from '../static/js/tour-data.js';

test('classroom roles have distinct menus and nested URLs',async()=>{
  globalThis.location = {pathname:'/teacher/courses/1/edit'};
  const {role,page,id,sub,sections,roles,enrolled} = await import('../static/js/portal/model.js');
  assert.deepEqual([role,page,id,sub],['teacher','courses',1,'edit']);
  assert.deepEqual(Object.keys(sections).sort(),Object.keys(roles).sort());
  assert.equal(enrolled({status:'pending'}),false);
  assert.equal(enrolled({status:'present'}),true);
  assert.equal(enrolled({status:'declined'}),false);
  assert.equal(enrolled({status:'approved'}),true);
  assert.equal(ROUTES.length,4);
  delete globalThis.location;
});
