#pragma once

#include <QByteArray>
#include <QVector>

namespace Wav {

// Samples in [-1, 1] as a 16-bit mono PCM WAV file. Louder samples are clipped.
QByteArray encode(const QVector<float> &samples, int rate);

}
