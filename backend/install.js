// ===== install.js — 「양식」 탭에 기본 양식 넣기 (DEFAULT_TEMPLATES 는 빌드 때 생성) =====

function installDefaultTemplates() {
  var s = tab_(TAB_TEMPLATES);
  var vals = s.getDataRange().getValues();
  DEFAULT_TEMPLATES.forEach(function (t) {
    var row = [t.id, t.name, t.version, t.html, t.staff, t.customer, t.consents, t.enabled];
    for (var i = 1; i < vals.length; i++) {
      if (str_(vals[i][0]).trim() === t.id) { s.getRange(i + 1, 1, 1, row.length).setValues([row]); return; }
    }
    s.appendRow(row);
    vals.push(row);
  });
}
