'use strict';
// The bridge from Drop's own window to the main process. Store pages never get this (they have no preload at all).
const { contextBridge, ipcRenderer } = require('electron');

const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('drop', {
  info: call('info'), ready: call('ready'), stores: call('stores'), storesMore: call('stores:more'), fav: call('fav'), pimg: call('pimg'), favorites: call('favorites'), favorite: call('favorite'),
  settings: call('settings'), setting: call('setting'),
  openTab: call('tab:open'), closeTab: call('tab:close'), activate: call('tab:activate'), tabs: call('tabs'), nav: call('tab:nav'), go: call('tab:go'),
  browserRect: call('browser:rect'), split: call('browser:split'), focusPage: call('browser:focus'),
  saved: call('saved'), save: call('save'), saveRecent: call('saveRecent'), updateSaved: call('saved:update'), removeSaved: call('saved:remove'), checkSaved: call('saved:check'), recent: call('recent'),
  orders: call('orders'), parse: call('parse'), carriers: call('carriers'), track: call('track'), trackTab: call('trackTab'),
  updateOrder: call('order:update'), removeOrder: call('order:remove'), refreshOrder: call('order:refresh'), openOrder: call('order:open'), clipboard: call('clipboard'),
  searchUrls: call('search:urls'), external: call('external'), copy: call('copy'), checkNow: call('checkNow'), clear: call('clear'),
  shopFeed: call('shop:feed'), shopStore: call('shop:store'), shopBest: call('shop:best'), snapshot: call('shop:snapshot'), shopProduct: call('shop:product'), shopSearch: call('shop:search'), shopSearchAll: call('shop:searchAll'), switchOpen: call('switch:open'), switchRead: call('switch:read'), switchApply: call('switch:apply'), onSearch: on('search:batch'), shopSave: call('shop:save'), shopBuy: call('shop:buy'), shopBecause: call('shop:because'), tasteNote: call('taste:note'), tasteClear: call('taste:clear'), tasteState: call('taste:state'), restoreSaved: call('saved:restore'), restoreOrder: call('order:restore'), exportData: call('data:export'), importData: call('data:import'),
  updState: call('upd:state'), updCheck: call('upd:check'), updInstall: call('upd:install'), updCancel: call('upd:cancel'), appearance: call('appearance'), rates: call('rates'), liveUI: call('liveui:state'), liveUIBuiltIn: call('liveui:builtin'),
  acctState: call('acct:state'), acctSignIn: call('acct:signin'), acctCancel: call('acct:cancel'), acctSignOut: call('acct:signout'), acctSync: call('acct:sync'), acctKind: call('acct:kind'), acctHint: call('acct:hint'), acctDelete: call('acct:delete'), onAcct: on('acct'),
  onTabs: on('tabs'), onSaved: on('saved'), onOrders: on('orders'), onRecent: on('recent'), onToast: on('toast'), onGoto: on('goto'), onKey: on('key'), onBusy: on('busy'), onUpdater: on('updater'), onRates: on('rates'),
});
