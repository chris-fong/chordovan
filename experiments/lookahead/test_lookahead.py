import numpy as np
import pytest
import soundfile

from lookahead import FIVE, HOP, ONE, SR, agreement, excerpt, features, one_network, stream_labels, whole_song_labels


@pytest.fixture(scope="module")
def noise():
    return np.random.default_rng(0).standard_normal(SR * 12).astype(np.float32) * 0.1


def test_agreement_counts_matching_frames():
    assert agreement(np.array([1, 1, 2, 2]), np.array([1, 1, 2, 3])) == 0.75


def test_agreement_rejects_different_lengths():
    with pytest.raises(ValueError):
        agreement(np.zeros(3), np.zeros(4))


def test_features_have_252_bins_and_one_row_per_hop(noise):
    assert features(noise).shape == (1 + len(noise) // HOP, 252)


def test_streaming_never_reads_future_audio(noise):
    y = noise.copy()
    y[SR * 8:] = 0
    a = stream_labels(noise, window_s=5.0, lookahead_s=1.2)
    b = stream_labels(y, window_s=5.0, lookahead_s=1.2)
    n = int((8.0 - 1.2 - 0.25) * SR / HOP)
    assert np.array_equal(a[:n], b[:n])


def test_streaming_labels_every_frame_once(noise):
    assert stream_labels(noise, window_s=5.0, lookahead_s=1.2).shape == whole_song_labels(noise).shape


def test_streaming_equals_whole_song_when_the_window_holds_everything(noise):
    x = noise[: SR * 3]
    assert np.array_equal(stream_labels(x, window_s=60.0, lookahead_s=60.0), whole_song_labels(x))


def test_one_network_is_a_fifth_of_the_model():
    path = one_network(FIVE)
    assert path == ONE and path.exists()
    assert path.stat().st_size < FIVE.stat().st_size / 4


@pytest.mark.parametrize("seconds, start, length", [(12, 0, 12), (45, 0, 45), (100, 30, 60), (300, 30, 60)])
def test_excerpt_skips_the_intro_only_when_the_song_is_long_enough(tmp_path, seconds, start, length):
    ramp = np.arange(seconds * 8000, dtype=np.float32) / (400 * 8000)     # value tells the time
    soundfile.write(tmp_path / "a.wav", ramp, 8000, subtype="FLOAT")
    x = excerpt(tmp_path / "a.wav")
    assert len(x) == pytest.approx(length * SR, abs=2)
    assert x[SR] * 400 == pytest.approx(start + 1, abs=0.05)
