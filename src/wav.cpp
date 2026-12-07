#include "wav.h"

#include <QtEndian>

#include <algorithm>

namespace Wav {

QByteArray encode(const QVector<float> &samples, int rate) {
    QByteArray pcm(samples.size() * 2, 0);
    for (qsizetype i = 0; i < samples.size(); ++i) {
        const float s = std::clamp(samples[i], -1.0f, 1.0f);
        qToLittleEndian<qint16>(qint16(s * 32767), pcm.data() + i * 2);
    }

    QByteArray wav;
    wav.reserve(44 + pcm.size());
    auto u32 = [&](quint32 v) { char b[4]; qToLittleEndian(v, b); wav.append(b, 4); };
    auto u16 = [&](quint16 v) { char b[2]; qToLittleEndian(v, b); wav.append(b, 2); };
    wav.append("RIFF");
    u32(36 + pcm.size());
    wav.append("WAVEfmt ");
    u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16);
    wav.append("data");
    u32(pcm.size());
    wav.append(pcm);
    return wav;
}

}
