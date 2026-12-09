import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, type Report } from './analytics.ts';

const days=[
 {day:'2024-02-26',working:true},
 {day:'2024-02-27',working:true},
 {day:'2024-02-28',working:true},
 {day:'2024-02-29',working:true},
];
const people=[{id:1,name:'Consultora'}];
const report=(day:string,data:Report['data'],status='submitted'):Report=>({user:1,day,data,status,version:1,reason:null});

test('maintains missing and zero values and ignores drafts',()=>{
 const summary=calculate(days,'2024-02-29',[
  report('2024-02-26',{contacts:0}),
  report('2024-02-28',{sales:3},'draft'),
 ],[],people);
 assert.deepEqual(summary.totals,{contacts:0});
 assert.equal(summary.ranking[0].missing,2);
 assert.equal(summary.target,null);
 assert.equal(summary.projection,null);
 assert.ok(summary.series.every(point=>point.actual===null));
});

test('paces across working days and keeps only the latest negotiation snapshot',()=>{
 const summary=calculate(days,'2024-02-27',[
  report('2024-02-27',{sales:1,negotiations:5},'resubmitted'),
  report('2024-02-26',{sales:3,negotiations:6}),
 ],[{user:1,metric:'sales',target:10}],people);
 assert.deepEqual(summary.totals,{sales:4,negotiations:5});
 assert.equal(summary.expected,5);
 assert.equal(summary.projection,8);
 assert.equal(summary.dailyRequired,3);
 assert.equal(summary.series.at(-1)?.actual,null);
 assert.equal(summary.series.at(-1)?.planned,10);
});

test('retains explicit zero targets and handles closed periods',()=>{
 const summary=calculate(days,'2024-03-01',[report('2024-02-29',{sales:0})],[{user:1,metric:'sales',target:0}],people);
 assert.equal(summary.target,0);
 assert.equal(summary.projection,0);
 assert.equal(summary.dailyRequired,null);
});

