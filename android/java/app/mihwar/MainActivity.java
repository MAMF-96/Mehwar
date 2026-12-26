package app.mihwar;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Starts the server and opens it in a browser. */
public final class MainActivity extends Activity {
    private TextView problem;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        int space = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER);
        page.setPadding(space, space, space, space);
        page.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);

        page.addView(text(R.string.name, 34, getColor(R.color.navy)));
        page.addView(text(R.string.intro, 16, getColor(R.color.navy)));
        page.addView(button(R.string.open, v -> open(false)));
        page.addView(button(R.string.choose, v -> open(true)));
        problem = text(R.string.port_used, 16, 0xffb91c1c);
        problem.setVisibility(View.GONE);
        page.addView(problem);
        page.addView(text(R.string.advice, 14, 0xff475569));

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setFitsSystemWindows(true);
        scroll.addView(page);
        setContentView(scroll);

        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
        start();
    }

    private boolean start() {
        boolean running = ServerService.start(this);
        if (!running) problem.setText(R.string.port_used);
        problem.setVisibility(running ? View.GONE : View.VISIBLE);
        return running;
    }

    private void open(boolean choose) {
        if (!start()) return;
        Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(LocalServer.ADDRESS + "/"));
        try {
            startActivity(choose ? Intent.createChooser(view, getString(R.string.choose)) : view);
        } catch (ActivityNotFoundException e) {
            problem.setText(R.string.no_browser);
            problem.setVisibility(View.VISIBLE);
        }
    }

    private TextView text(int content, int size, int color) {
        TextView view = new TextView(this);
        view.setText(content);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        view.setPadding(0, size, 0, size);
        return view;
    }

    private Button button(int label, View.OnClickListener onClick) {
        Button view = new Button(this);
        view.setText(label);
        view.setTextSize(18);
        view.setOnClickListener(onClick);
        return view;
    }
}
