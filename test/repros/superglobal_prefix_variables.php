<?hh

function f(): void {
  $_POST_KEYS = vec[];
  $_GETTER = 1;
  $_SERVERS = 2;
  $_ENVIRONMENT = $_GETTER + $_SERVERS;
}
