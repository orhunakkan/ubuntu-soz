#include "paths.h"

#include <QDir>
#include <QFileInfo>
#include <QSaveFile>
#include <QtGlobal>

#include <unistd.h>

namespace {

QString envOr(const char *name, const QString &fallback) {
    const QString value = qEnvironmentVariable(name);
    return value.isEmpty() ? fallback : value;
}

QString home() { return QDir::homePath(); }

}

namespace Paths {

QString runtimeDir() {
    return envOr("XDG_RUNTIME_DIR", QStringLiteral("/run/user/%1").arg(getuid())) + "/soz";
}

QString socket() { return runtimeDir() + "/soz.sock"; }
QString enabledFile() { return runtimeDir() + "/enabled"; }
QString phaseFile() { return runtimeDir() + "/phase"; }
QString languageFile() { return runtimeDir() + "/language"; }
QString lastFile() { return runtimeDir() + "/last.json"; }

QString modelDir() {
    const QString override = qEnvironmentVariable("SOZ_MODEL_DIR");
    if (!override.isEmpty())
        return override;
    return envOr("XDG_DATA_HOME", home() + "/.local/share") + "/soz/models";
}

QString modelFile() {
    const QString override = qEnvironmentVariable("SOZ_MODEL");
    return override.isEmpty() ? modelDir() + "/ggml-large-v3-turbo-q8_0.bin" : override;
}

bool writeAtomically(const QString &path, const QByteArray &data) {
    QDir().mkpath(QFileInfo(path).absolutePath());
    QSaveFile file(path);
    if (!file.open(QIODevice::WriteOnly))
        return false;
    file.write(data);
    return file.commit();
}

}
