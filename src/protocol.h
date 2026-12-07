#pragma once

#include <QByteArray>
#include <QString>

// The socket protocol between `soz start|stop|toggle|cancel|status` and the
// daemon: one request line per connection, answered by one JSON line.
//
//   start  [en|tr]   language omitted: en
//   toggle [en|tr]   stops a recording in progress, which keeps its language
//   stop
//   cancel
//   status
//
// Tokens are separated by spaces. A command given more tokens than it takes
// is an error rather than silently ignored, so a mistyped request never does
// something other than what was asked.
namespace Protocol {

struct Request {
    QString command;    // empty when error is set
    QString language;   // set for start and toggle only
    QString error;      // why the line was refused; empty when it is valid
};

Request parse(const QByteArray &line);

}
