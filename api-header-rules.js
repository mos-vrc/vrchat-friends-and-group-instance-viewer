// Origin rules use small URL filters; exact write validation is in the worker.
export function buildApiHeaderRules(extensionId, userAgent) {
  const own = {initiatorDomains:[extensionId],resourceTypes:['xmlhttprequest']};
  const origin = (id, urlFilter, requestMethods) => ({
    id, priority:100,
    action:{type:'modifyHeaders',requestHeaders:[{header:'origin',operation:'set',value:'https://vrchat.com'}]},
    condition:{...own,urlFilter,requestDomains:['vrchat.com'],requestMethods},
  });
  return [{
    id:1001,priority:100,
    action:{type:'modifyHeaders',requestHeaders:[{header:'user-agent',operation:'append',value:userAgent}]},
    condition:{...own,regexFilter:'^https://(vrchat\\.com|api\\.vrchat\\.cloud)/api/1/',requestDomains:['vrchat.com','api.vrchat.cloud']},
  },
  origin(1002,'|https://vrchat.com/api/1/favorites|',['post']),
  origin(1003,'|https://vrchat.com/api/1/favorites/fvrt_*',['delete']),
  origin(1004,'|https://vrchat.com/api/1/favorite/group/',['put']),
  origin(1005,'|https://vrchat.com/api/1/invite/myself/to/',['post']),
  origin(1006,'|https://vrchat.com/api/1/auth/user/notifications/',['put']),
  origin(1007,'|https://vrchat.com/api/1/invite/',['post']),
  origin(1008,'|https://vrchat.com/api/1/notifications/',['post']),
  origin(1009,'|https://vrchat.com/api/1/message/',['put']),
  // The calendar follow endpoint rejects non-vrchat.com Origins outright
  // (403 "Origin ... not acceptable", verified live 2026-11-17), unlike
  // the older write endpoints. Same treatment as the other writes.
  {
    id:1010,priority:100,
    action:{type:'modifyHeaders',requestHeaders:[{header:'origin',operation:'set',value:'https://vrchat.com'}]},
    condition:{...own,regexFilter:'^https://vrchat\\.com/api/1/calendar/grp_[^/]+/cal_[^/]+/follow$',requestDomains:['vrchat.com'],requestMethods:['post']},
  },
  // Friend note save (POST /userNotes): same Origin treatment as the
  // other writes, per the codebase convention that every write pairs
  // with an Origin rewrite.
  origin(1011,'|https://vrchat.com/api/1/userNotes|',['post'])];
}
