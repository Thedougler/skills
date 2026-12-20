// jquery-free!! just xhr
function load(){var x=new XMLHttpRequest();x.open('GET','/items?search='+(window.s||''));x.onload=function(){document.getElementById('list').innerHTML=x.responseText};x.send()}
window.onload=load;
